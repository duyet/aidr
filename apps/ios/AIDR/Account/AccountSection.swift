import AIDRKit
import ClerkKit
import ClerkKitUI
import SwiftUI

struct AccountSection: View {
  let lang: Lang

  @State private var showingAuth = false
  @State private var working = false
  @State private var failure: String?

  var body: some View {
    let user = Clerk.shared.user
    Section {
      statusRow(user)

      if user != nil {
        syncRows

        Button(t("Đăng xuất", "Sign out")) {
          Task { await signOut() }
        }
        .disabled(working)
        .accessibilityIdentifier("settings-account-sign-out")
      }

      if let failure {
        Text(failure)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("settings-account-error")
      }
    } footer: {
      if user == nil {
        SettingsFootnote(text: t(
          "Không bắt buộc. Mọi tính năng vẫn dùng được khi chưa đăng nhập. Cài đặt của bạn nằm trên \(DeviceName.viThis), trừ những gì thông báo đẩy cần; khi đăng nhập, chúng được lưu cùng tài khoản và theo bạn sang thiết bị khác.",
          "Optional. Everything in the app works without an account. Your settings stay on \(DeviceName.enThis), apart from what push notifications need; once you sign in, they are kept with your account and follow you to your other devices."))
          .accessibilityIdentifier("settings-account-sync-note")
      } else {
        SettingsFootnote(text: t(
          "Chủ đề, dòng tin, ngôn ngữ, giao diện và giờ thông báo được lưu cùng tài khoản. Quyền nhận thông báo vẫn riêng cho từng máy. Để xóa tài khoản, quay lại và mở Quyền riêng tư.",
          "Your topics, timeline, language, look and notification time are kept with your account. Permission to notify stays with each device. To delete your account, go back and open Privacy."))
          .accessibilityIdentifier("settings-account-sync-note")
      }
    }
    .listRowBackground(Palette.muted)
  }

  private func statusRow(_ user: User?) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      if let user {
        let label = AccountLabel(
          firstName: user.firstName, lastName: user.lastName, username: user.username,
          email: user.primaryEmailAddress?.emailAddress)
        VStack(alignment: .leading, spacing: 2) {
          Text(label?.title ?? t("Đã đăng nhập", "Signed in"))
            .font(.inter(16, .semibold, relativeTo: .body))
          if let subtitle = label?.subtitle {
            Text(subtitle)
              .font(.inter(14, relativeTo: .callout))
              .foregroundStyle(Palette.mutedForeground)
          }
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("settings-account-user")
      } else {
        Button(t("Đăng nhập", "Sign in")) {
          failure = nil
          showingAuth = true
          track(.signIn(.start))
        }
        .accessibilityIdentifier("settings-account-sign-in")
      }
    }
    .onChange(of: user != nil) { _, signedIn in
      if signedIn, showingAuth { track(.signIn(.done)) }
    }
    .sheet(isPresented: $showingAuth) {
      AuthView()
        .environment(Clerk.shared)
    }
  }

  @ViewBuilder private var syncRows: some View {
    let sync = PrefsSync.shared
    if let status = syncStatus(sync.status) {
      Text(status)
        .font(.inter(14, relativeTo: .callout))
        .foregroundStyle(Palette.mutedForeground)
        .accessibilityIdentifier("settings-account-sync-status")
    }
    if let report = sync.report, !report.isEmpty {
      if !report.deviceValues.isEmpty {
        Text(t(
          "\(report.deviceValues.count) cài đặt trên \(DeviceName.viThis) đã được thay bằng cài đặt của tài khoản.",
          "\(report.deviceValues.count) settings on \(DeviceName.enThis) were replaced by your account's."))
          .font(.inter(14, relativeTo: .callout))
        Button(t("Giữ cài đặt của \(DeviceName.viThis)", "Keep \(DeviceName.enThis)'s")) { sync.keep(.device) }
          .accessibilityIdentifier("settings-account-sync-keep-device")
      }
      if !report.accountValues.isEmpty {
        Text(t(
          "\(report.accountValues.count) cài đặt trong tài khoản đã được thay bằng cài đặt của \(DeviceName.viThis).",
          "\(report.accountValues.count) settings in your account were replaced by \(DeviceName.enThis)'s."))
          .font(.inter(14, relativeTo: .callout))
        Button(t("Dùng cài đặt của tài khoản", "Use your account's")) { sync.keep(.account) }
          .accessibilityIdentifier("settings-account-sync-keep-account")
      }
      Button(t("Giữ như hiện tại", "Keep as it is")) { sync.dismissReport() }
        .accessibilityIdentifier("settings-account-sync-dismiss")
    }
  }

  private func syncStatus(_ status: PrefsSyncStatus) -> String? {
    switch status {
    case .syncing: return t("Đang đồng bộ cài đặt…", "Syncing settings…")
    case .synced: return t("Cài đặt đã đồng bộ với tài khoản", "Settings synced with your account")
    case .pending: return t("Sẽ đồng bộ khi có mạng", "Will sync when you're online")
    case .signedOut: return nil
    }
  }

  private func signOut() async {
    working = true
    defer { working = false }
    do {
      try await Clerk.shared.auth.signOut()
      failure = nil
    } catch {
      failure = t("Không đăng xuất được: ", "Could not sign out: ") + error.localizedDescription
    }
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}

struct DeleteAccountSection: View {
  let lang: Lang

  @State private var confirming = false
  @State private var working = false
  @State private var failure: String?

  var body: some View {
    Section {
      Button(t("Xóa tài khoản", "Delete account"), role: .destructive) { confirming = true }
        .disabled(working)
        .accessibilityIdentifier("settings-account-delete")
        .confirmationDialog(
          t("Xóa tài khoản AI;DR?", "Delete your AI;DR account?"), isPresented: $confirming, titleVisibility: .visible
        ) {
          Button(t("Xóa tài khoản", "Delete account"), role: .destructive) {
            Task { await deleteAccount() }
          }
          .accessibilityIdentifier("settings-account-delete-confirm")
          Button(t("Hủy", "Cancel"), role: .cancel) {}
        } message: {
          Text(t(
            "Tài khoản, thông tin đăng nhập, cài đặt và câu hỏi về tin lưu cùng tài khoản sẽ bị xóa vĩnh viễn. Cài đặt trên \(DeviceName.viThis) vẫn giữ nguyên. Không thể hoàn tác.",
            "Your account, its sign-in details, and the settings and story questions kept with it are deleted for good. The settings on \(DeviceName.enThis) stay. This cannot be undone."))
        }

      if let failure {
        Text(failure)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("settings-account-delete-error")
      }
    } footer: {
      SettingsFootnote(text: t(
        "Xóa tài khoản sẽ xóa vĩnh viễn tài khoản AI;DR của bạn, các cài đặt và câu hỏi về tin lưu cùng tài khoản. Cài đặt trên \(DeviceName.viThis) vẫn giữ nguyên.",
        "Deleting your account removes your AI;DR account and the settings and story questions kept with it for good. The settings on \(DeviceName.enThis) stay."))
    }
    .listRowBackground(Palette.muted)
  }

  private func deleteAccount() async {
    guard let user = Clerk.shared.user else { return }
    working = true
    defer { working = false }
    PrefsSync.shared.accountDeleted()
    do {
      _ = try await user.delete()
      StoryAgentConsent.withdraw()
      failure = nil
    } catch {
      PrefsSync.shared.signedIn(user.id)
      failure = t(
        "Không xóa được tài khoản. Hãy đăng xuất, đăng nhập lại rồi thử lại. ",
        "Could not delete the account. Sign out, sign in again, then try again. ") + error.localizedDescription
    }
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
