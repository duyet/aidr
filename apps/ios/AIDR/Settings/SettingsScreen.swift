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

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          pageRow(
            t("Ngôn ngữ", "Language"), "globe",
            value: LanguageSettingsScreen.name(prefsStore.prefs.language, in: shown),
            id: "settings-row-language", page: LanguageSettingsScreen(store: prefsStore))
          interestsRow
        }
        .listRowBackground(Palette.muted)

        PresetSection(store: prefsStore, lang: shown)

        Section {
          pageRow(
            t("Hiển thị và chữ", "Display & text"), "textformat.size", value: appearanceName,
            id: "settings-row-display", page: DisplaySettingsScreen(store: prefsStore))
          pageRow(
            t("Bố cục", "Layout"), "rectangle.grid.1x2", value: layoutName,
            id: "settings-row-layout", page: LayoutSettingsScreen(store: prefsStore))
        }
        .listRowBackground(Palette.muted)

        Section {
          pageRow(
            t("Thông báo", "Notifications"), "bell", value: notifyValue,
            id: "settings-row-notifications", page: NotificationSettingsScreen(model: model))
          pageRow(
            t("Nội dung đã lưu", "Stored content"), "internaldrive", value: model.storedSize,
            id: "settings-row-storage", page: StorageSettingsScreen(model: model))
        }
        .listRowBackground(Palette.muted)

        Section {
          pageRow(
            t("Tài khoản", "Account"), "person.crop.circle", value: accountValue,
            id: "settings-row-account", page: AccountSettingsScreen())
          pageRow(
            t("Quyền riêng tư", "Privacy"), "hand.raised",
            id: "settings-privacy", page: PrivacySettingsScreen())
          pageRow(
            t("Về AI;DR", "About AI;DR"), "info.circle", value: shortVersion,
            id: "settings-row-about", page: AboutSettingsScreen())
        }
        .listRowBackground(Palette.muted)

        setupSection
        resetSection
      }
      .modifier(SettingsPage(title: t("Cài đặt", "Settings"), done: t("Xong", "Done")))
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
        Text(InterestsSettingsScreen.summary(prefsStore.prefs.interests, lang: shown))
          .font(.inter(14, relativeTo: .callout))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(1)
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
        if let value {
          Text(value)
            .font(.inter(14, relativeTo: .callout))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(1)
        }
      } label: {
        Label(title, systemImage: symbol)
      }
    }
    .accessibilityIdentifier(id)
  }

  private var setupSection: some View {
    Section {
      Button(t("Chạy lại phần thiết lập", "Run setup again")) { showSetup = true }
        .foregroundStyle(Palette.accent)
        .accessibilityIdentifier("settings-run-setup")
    } footer: {
      SettingsFootnote(text: t(
        "Đi lại ngôn ngữ, chủ đề, giao diện và bản tin. Bỏ qua thì giữ như hiện tại.",
        "Walks through language, interests, look and the daily brief again. Skip keeps what you have now."))
    }
    .listRowBackground(Palette.muted)
  }

  private var resetSection: some View {
    Section {
      Button(t("Khôi phục mặc định", "Reset to defaults")) { prefsStore.reset() }
        .accessibilityIdentifier("settings-reset")
    } footer: {
      VStack(alignment: .leading, spacing: 0) {
        SettingsFootnote(text: t(
          "Đưa ngôn ngữ, phong cách, chữ, màu, bố cục, chủ đề quan tâm và mục Hôm nay hiển thị về như ban đầu. Thông báo và tài khoản không đổi.",
          "Puts language, style, text, colors, layout, interests and what Today shows back as they were. Notifications and your account are not changed."))
        SettingsBrandMark()
      }
    }
    .listRowBackground(Palette.muted)
  }

  // MARK: Values

  private var appearanceName: String? {
    DisplaySettingsScreen.looks.first { $0.value == prefsStore.prefs.appearance }.map { t($0.vi, $0.en) }
  }

  private var layoutName: String {
    switch prefsStore.prefs.layout {
    case .compact: t("Gọn", "Compact")
    case .comfortable: t("Thoáng", "Comfortable")
    case .newspaper: t("Báo", "Newspaper")
    }
  }

  private var notifyValue: String {
    guard notifyEnabled else { return t("Tắt", "Off") }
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

  private var accountValue: String {
    guard let user = Clerk.shared.user else { return t("Chưa đăng nhập", "Not signed in") }
    let label = AccountLabel(
      firstName: user.firstName, lastName: user.lastName, username: user.username,
      email: user.primaryEmailAddress?.emailAddress)
    return label?.title ?? t("Đã đăng nhập", "Signed in")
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
