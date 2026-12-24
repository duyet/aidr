import AIDRKit
import ClerkKit
import SwiftUI

struct SettingsScreen: View {
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.scenePhase) private var scenePhase
  @State private var model = SettingsModel()
  @AppStorage(SettingsKey.notifyEnabled) private var notifyEnabled = false
  @AppStorage(SettingsKey.notifyDaily) private var notifyDaily = true
  @AppStorage(SettingsKey.notifyMinutes) private var notifyMinutes = NotifyPrefs.defaultMinutes
  @AppStorage(SettingsKey.notifyHours) private var notifyHours = NotifyHours.anytime.rawValue
  @AppStorage(SettingsKey.notifyWeekdays) private var notifyWeekdays = false
  @State private var showSetup = false
  @State private var showInterests = false
  @State private var showNotifications = false
  @State private var confirmingReset = false

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    NavigationStack {
      Form {
        SettingsGroup { accountRow }

        SettingsGroup {
          pageRow(
            t("Ngôn ngữ", "Language"), "globe",
            value: LanguageSettingsScreen.name(prefsStore.prefs.language, in: shown),
            id: "settings-row-language", page: LanguageSettingsScreen(store: prefsStore))
          interestsRow
        }

        SettingsGroup {
          PresetCards(store: prefsStore, lang: shown)
          pageRow(
            t("Giao diện", "Look"), "textformat.size", value: lookValue,
            id: "settings-row-look", page: LookSettingsScreen(store: prefsStore, model: model))
        }

        SettingsGroup {
          notificationsRow
          pageRow(
            t("Widget và chia sẻ", "Widgets and sharing"), "square.grid.3x1.below.line.grid.1x2",
            id: "settings-row-widgets", page: WidgetsSharingScreen())
        }

        SettingsGroup {
          pageRow(
            t("Nội dung đã lưu", "Stored content"), "internaldrive", value: model.storedSize,
            id: "settings-row-storage", page: StorageSettingsScreen(model: model))
          pageRow(
            t("Quyền riêng tư", "Privacy"), "hand.raised",
            id: "settings-privacy", page: PrivacySettingsScreen())
          pageRow(
            t("Về AI;DR", "About AI;DR"), "info.circle", value: shortVersion,
            id: "settings-row-about", page: AboutSettingsScreen())
        }

        Section { lastActions }
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
      }
      .contentMargins(.top, Spacing.sm, for: .scrollContent)
      .navigationDestination(isPresented: $showNotifications) { NotificationSettingsScreen(model: model) }
      .modifier(SettingsPage(title: t("Cài đặt", "Settings"), done: t("Xong", "Done"), large: true))
      .fullScreenCover(isPresented: $showSetup) {
        OnboardingFlow(store: prefsStore) { _ in showSetup = false }
      }
      .fullScreenCover(isPresented: $showInterests) {
        OnboardingFlow(store: prefsStore, start: .interests, interestsOnly: true) { _ in showInterests = false }
      }
    }
    .tint(Palette.foreground)
    .environment(\.locale, shown.locale)
    .task { await syncAuthorization() }
    .task {
      while model.editionUpdated == nil, !Task.isCancelled {
        await model.refreshEdition()
        if model.editionUpdated != nil { break }
        try? await Task.sleep(for: .seconds(3))
      }
    }
    .onChange(of: scenePhase) { _, phase in
      guard phase == .active else { return }
      Task {
        await syncAuthorization()
        await model.refreshEdition()
      }
    }
    .task { await model.refreshStorage() }
    .onChange(of: prefsStore.prefs.language) {
      track(.languageSwitch(to: shown))
      Task { await model.reschedule(lang: shown) }
    }
  }

  // MARK: Rows

  private var interestsRow: some View {
    Button {
      showInterests = true
    } label: {
      LabeledContent {
        HStack(spacing: 6) {
          valueText(InterestsSettingsScreen.summary(prefsStore.prefs.interests, lang: shown))
          Image(systemName: "chevron.right")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(.tertiary)
            .padding(.trailing, 2)
            .accessibilityHidden(true)
        }
      } label: {
        Label(t("Chủ đề quan tâm", "Interests"), systemImage: "square.grid.2x2")
      }
    }
    .foregroundStyle(Palette.foreground)
    .accessibilityIdentifier("settings-row-interests")
  }

  private func pageRow<Page: View>(
    _ title: String, _ symbol: String, value: String? = nil, id: String, page: Page
  ) -> some View {
    NavigationLink {
      page
    } label: {
      LabeledContent {
        if let value { valueText(value) }
      } label: {
        Label(title, systemImage: symbol)
      }
    }
    .accessibilityIdentifier(id)
  }

  private func valueText(_ value: String) -> some View {
    Text(value)
      .font(.inter(14, relativeTo: .callout))
      .foregroundStyle(Palette.mutedForeground)
      .lineLimit(1)
  }

  private var accountRow: some View {
    let user = Clerk.shared.user
    let label = user.flatMap {
      AccountLabel(
        firstName: $0.firstName, lastName: $0.lastName, username: $0.username,
        email: $0.primaryEmailAddress?.emailAddress)
    }
    return NavigationLink {
      AccountSettingsScreen()
    } label: {
      HStack(spacing: Spacing.md) {
        Group {
          if let initial = label?.title.first {
            Text(String(initial).uppercased()).font(.inter(17, .bold))
          } else {
            Image(systemName: "person.fill").font(.system(size: 17, weight: .semibold))
          }
        }
        .foregroundStyle(Palette.signalInk)
        .frame(width: 42, height: 42)
        .background(Palette.signal, in: Circle())
        .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 1) {
          Text(label?.title ?? (user == nil ? t("Đăng nhập", "Sign in") : t("Đã đăng nhập", "Signed in")))
            .font(.inter(16, .semibold, relativeTo: .body))
          if let detail = user == nil ? t("Bạn chưa đăng nhập", "You are not signed in") : label?.subtitle {
            Text(detail)
              .font(.inter(13, relativeTo: .footnote))
              .foregroundStyle(Palette.mutedForeground)
          }
        }
        .lineLimit(1)
      }
      .padding(.vertical, 2)
    }
    .accessibilityIdentifier("settings-row-account")
  }

  /// The row opens the page. The switch works from here.
  private var notificationsRow: some View {
    HStack(spacing: Spacing.sm) {
      Button {
        showNotifications = true
      } label: {
        LabeledContent {
          if notifyEnabled { valueText(notifyValue) }
        } label: {
          Label(t("Thông báo", "Notifications"), systemImage: "bell")
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("settings-row-notifications")
      Toggle(t("Cho phép thông báo", "Allow notifications"), isOn: Binding(
        get: { notifyEnabled },
        set: { on in
          Task {
            // Not allowed: the page says why and links to iPhone Settings.
            if await model.setNotify(on, lang: shown) != on { showNotifications = true }
          }
        }))
        .labelsHidden()
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-notify-switch")
    }
  }

  private var lastActions: some View {
    HStack(spacing: Spacing.xl) {
      Button(t("Chạy lại thiết lập", "Run setup again")) { showSetup = true }
        .accessibilityIdentifier("settings-run-setup")
      Button(t("Khôi phục mặc định", "Reset to defaults")) { confirmingReset = true }
        .accessibilityIdentifier("settings-reset")
        .confirmationDialog(
          t("Khôi phục mặc định?", "Reset to defaults?"), isPresented: $confirmingReset, titleVisibility: .visible
        ) {
          Button(t("Khôi phục", "Reset"), role: .destructive) { prefsStore.reset() }
            .accessibilityIdentifier("settings-reset-confirm")
          Button(t("Hủy", "Cancel"), role: .cancel) {}
        } message: {
          Text(t(
            "Đưa ngôn ngữ, phong cách, chữ, màu, bố cục, chủ đề quan tâm và mục Hôm nay hiển thị về như ban đầu. Thông báo và tài khoản không đổi.",
            "Puts language, style, text, colors, layout, interests and what Today shows back as they were. Notifications and your account are not changed."))
        }
    }
    .font(.inter(14, .medium, relativeTo: .footnote))
    .foregroundStyle(Palette.mutedForeground)
    .buttonStyle(.plain)
    .multilineTextAlignment(.center)
    .frame(maxWidth: .infinity, minHeight: 44)
  }

  // MARK: Values

  private var lookValue: String {
    let prefs = prefsStore.prefs
    return LookSettingsScreen.name(prefs.appearance, in: shown) + ", " + LookSettingsScreen.name(prefs.layout, in: shown)
  }

  private var notifyValue: String {
    var parts: [String] = []
    if notifyDaily,
      let time = Calendar.current.date(bySettingHour: notifyMinutes / 60, minute: notifyMinutes % 60, second: 0, of: Date())
    {
      parts.append(time.formatted(.dateTime.hour().minute().locale(shown.locale)))
    }
    switch NotifyHours(rawValue: notifyHours) ?? .anytime {
    case .anytime: break
    case .morning: parts.append(t("Sáng", "Morning"))
    case .day: parts.append(t("Ngày", "Day"))
    case .evening: parts.append(t("Tối", "Evening"))
    case .custom: parts.append(t("Giờ riêng", "Custom"))
    }
    if notifyWeekdays { parts.append(t("Ngày thường", "Weekdays")) }
    return parts.isEmpty ? t("Bật", "On") : parts.joined(separator: " · ")
  }

  private var shortVersion: String {
    Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
  }

  // MARK: State

  private func syncAuthorization() async {
    await model.refreshAuthorization()
    if notifyEnabled != model.authorization.keepsSwitchOn(notifyEnabled) {
      notifyEnabled = false
      model.cancel()
    }
  }

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}
