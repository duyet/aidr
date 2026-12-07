import AIDRKit
import ClerkKit
import ClerkKitUI
import SwiftUI

/// Settings > Account. Signing in is optional: a signed-out reader keeps every
/// feature. Signed out it offers Clerk's AuthView; signed in it shows who and
/// Sign out. Delete account sits under Privacy.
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
        SettingsFootnote(text: t("Không bắt buộc. Mọi tính năng vẫn dùng được khi chưa đăng nhập.", "Optional. Everything in the app works without an account."))
      } else {
        SettingsFootnote(text: t("Để xóa tài khoản, quay lại và mở Quyền riêng tư.", "To delete your account, go back and open Privacy."))
      }
    }
    .listRowBackground(Palette.muted)
  }

  /// One row in both states, so the AuthView sheet hangs on a view that stays
  /// put when sign-in completes. A modifier on the Section would be copied to
  /// every row and present the sheet more than once.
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
    // Signed in while the sheet was open: the step finished.
    .onChange(of: user != nil) { _, signedIn in
      if signedIn, showingAuth { track(.signIn(.done)) }
    }
    .sheet(isPresented: $showingAuth) {
      AuthView()
        .environment(Clerk.shared)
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

/// Delete account, shown under Privacy while signed in. Asks first.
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
            "Tài khoản và thông tin đăng nhập của bạn sẽ bị xóa vĩnh viễn. Không thể hoàn tác.",
            "Your account and its sign-in details are deleted for good. This cannot be undone."))
        }

      if let failure {
        Text(failure)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("settings-account-delete-error")
      }
    } footer: {
      SettingsFootnote(text: t("Xóa tài khoản sẽ xóa vĩnh viễn tài khoản AI;DR của bạn.", "Deleting your account removes your AI;DR account for good."))
    }
    .listRowBackground(Palette.muted)
  }

  private func deleteAccount() async {
    guard let user = Clerk.shared.user else { return }
    working = true
    defer { working = false }
    do {
      _ = try await user.delete()
      failure = nil
    } catch {
      // A sign-in that is too old for a sensitive change also lands here.
      failure = t(
        "Không xóa được tài khoản. Hãy đăng xuất, đăng nhập lại rồi thử lại. ",
        "Could not delete the account. Sign out, sign in again, then try again. ") + error.localizedDescription
    }
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
