import AIDRKit
import SwiftUI

/// Customize and Settings in one sheet: the look of the reader (live behind the
/// sheet), language, the daily notification, links and the version. It owns its
/// NavigationStack and its Done button. RootView presents it; read the reader's
/// language from the store, not from `lang`, which only seeds the first frame.
struct SettingsScreen: View {
  let lang: Lang

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.dismiss) private var dismiss
  @Environment(\.openURL) private var openURL
  @Environment(\.scenePhase) private var scenePhase
  @State private var model = SettingsModel()
  @State private var confirmingClear = false
  @State private var contributing = false
  @AppStorage(SettingsKey.notifyEnabled) private var notifyEnabled = false
  @AppStorage(SettingsKey.notifyMinutes) private var notifyMinutes = NotifyPrefs.defaultMinutes
  // The kinds under the main switch; absent means on, as NotifyPrefs reads them.
  @AppStorage(SettingsKey.notifyDaily) private var notifyDaily = true
  @AppStorage(SettingsKey.notifyEditionReady) private var notifyEditionReady = true
  @AppStorage(SettingsKey.notifyTrending) private var notifyTrending = true
  @AppStorage(SettingsKey.notifyWeekly) private var notifyWeekly = true
  @AppStorage(AnalyticsClient.enabledKey) private var shareUsage = true

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    @Bindable var store = prefsStore
    NavigationStack {
      ScrollViewReader { proxy in
        Form {
          languageSection
          CustomizeSections(store: store, lang: shown)
          notificationSection
          analyticsSection
          storageSection
          AccountSection(lang: shown)
          linksSection
          resetSection
          aboutSection
        }
        .font(.inter(16, relativeTo: .body))
        .foregroundStyle(Palette.foreground)
        .scrollContentBackground(.hidden)
        .background(Palette.background)
        // Presented from the Form, not from a Section: a modifier on a Section lands on its rows.
        .sheet(isPresented: $contributing) { ContributeSheet(lang: shown) }
        .navigationTitle(shown.pick("Cài đặt", "Settings"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button(shown.pick("Xong", "Done")) { dismiss() }
              .accessibilityIdentifier("settings-done")
          }
        }
        .task {
          guard let row = SettingsHooks.initialRow else { return }
          try? await Task.sleep(for: .milliseconds(500))
          // A little below the top, so the section header shows above the row.
          proxy.scrollTo(row, anchor: UnitPoint(x: 0.5, y: 0.12))
        }
      }
    }
    .tint(Palette.foreground)
    .environment(\.locale, shown.locale)
    .task { await syncAuthorization() }
    .task {
      // The first fetch can land while the sheet is already open.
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
      // The pending notification is in the old language.
      Task { await model.reschedule(lang: shown) }
    }
    .onChange(of: notifyMinutes) {
      Task { await model.reschedule(lang: shown) }
    }
  }

  // MARK: Sections

  /// One line of segments, not a row per language.
  private var languageSection: some View {
    Section {
      HStack(spacing: 2) {
        ForEach(ReaderLanguage.allCases, id: \.self) { option in
          let selected = prefsStore.prefs.language == option
          Button {
            prefsStore.prefs.language = option
          } label: {
            Text(languageName(option))
              .font(.inter(14, .semibold, relativeTo: .callout))
              .foregroundStyle(selected ? Palette.foreground : Palette.mutedForeground)
              .lineLimit(1)
              .minimumScaleFactor(0.7)
              .frame(maxWidth: .infinity, minHeight: 36)
              .background {
                if selected {
                  Capsule().fill(Palette.background).shadow(color: .black.opacity(0.08), radius: 2, y: 1)
                }
              }
              .contentShape(Capsule())
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(selected ? .isSelected : [])
          .accessibilityIdentifier("settings-language-\(option.rawValue)")
        }
      }
      .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
    } header: {
      SettingsHeader(text: t("Ngôn ngữ", "Language"), lang: shown)
    }
    .listRowBackground(Palette.muted)
  }

  /// Each language in its own name; only "System" follows the sheet.
  private func languageName(_ option: ReaderLanguage) -> String {
    switch option {
    case .system: t("Theo máy", "System")
    case .vi: "Tiếng Việt"
    case .en: "English"
    }
  }

  private var notificationSection: some View {
    Section {
      Toggle(isOn: notifyBinding) {
        Text(t("Cho phép thông báo", "Allow notifications"))
      }
      .tint(Palette.accent)
      .accessibilityIdentifier("settings-notify-toggle")
      .id("settings-notify-toggle")

      if notifyEnabled {
        Toggle(isOn: $notifyDaily) {
          Text(t("Bản tin hằng ngày", "Daily edition"))
        }
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-notify-daily")

        if notifyDaily {
          DatePicker(selection: timeBinding, displayedComponents: .hourAndMinute) {
            Text(t("Giờ nhận", "Time"))
          }
          .accessibilityIdentifier("settings-notify-time")

          Toggle(isOn: $notifyEditionReady) {
            Text(t("Báo ngay khi có bản mới", "Also as soon as it's out"))
          }
          .tint(Palette.accent)
          .accessibilityIdentifier("settings-notify-ready")
        }

        Toggle(isOn: $notifyTrending) {
          Text(t("Tin Trending", "Trending stories"))
        }
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-notify-trending")

        Toggle(isOn: $notifyWeekly) {
          Text(t("Bản tin tuần", "Weekly edition"))
        }
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-notify-weekly")

        // A developer's check, not a reader's setting: debug builds only, and not in the screenshots.
        #if DEBUG
        if !AppStoreFixture.isRequested {
          Button {
            Task { await model.sendTest(lang: shown) }
          } label: {
            HStack {
              Text(t("Gửi thử ngay", "Send a test now"))
              Spacer()
              testStatus
            }
          }
          .disabled(model.test == .sending)
          .accessibilityIdentifier("settings-test-button")
        }
        #endif
      }

      LabeledContent(t("Bản tin đã lưu", "Saved edition")) {
        savedEditionAge
      }
      .accessibilityIdentifier("settings-edition-age")

      if model.authorization == .denied {
        Button(t("Mở Cài đặt của iPhone", "Open iPhone Settings")) {
          if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
        }
        .accessibilityIdentifier("settings-open-system")
      }
    } header: {
      SettingsHeader(text: t("Thông báo", "Notifications"), lang: shown)
    } footer: {
      if model.authorization == .denied {
        SettingsFootnote(text: t("Thông báo đang tắt cho AI;DR trong Cài đặt của iPhone.", "Notifications are off for AI;DR in iPhone Settings."))
      } else {
        SettingsFootnote(text: t(
          "Bản tin hằng ngày đến vào giờ bạn chọn, kèm tin nổi bật nhất và ảnh; bật “Báo ngay khi có bản mới” để nhận thêm một thông báo khi bản mới vừa ra. Tin Trending là những tin kênh Telegram AI;DR đăng trong ngày. Bản tin tuần báo khi số tuần trước đã ra.\n\nĐây không phải thông báo đẩy tức thì: ứng dụng chỉ thấy tin mới khi bạn mở nó hoặc khi iPhone làm mới nền, nên thông báo có thể đến muộn.",
          "The daily edition arrives at the time you pick, with the top story and its picture; “Also as soon as it's out” adds a banner when a new edition appears. Trending stories are the ones the AI;DR Telegram channel posts during the day. The weekly edition tells you when last week's issue is out.\n\nThese are not instant push notifications: the app only sees news when you open it or when iPhone refreshes it in the background, so a banner can arrive late."))
      }
    }
    .listRowBackground(Palette.muted)
    .onChange(of: notifyDaily) { _, on in
      track(.notifyToggle(.daily, on: on))
      // Off removes the timed requests; on schedules them again.
      Task { await model.reschedule(lang: shown) }
    }
    .onChange(of: notifyEditionReady) { _, on in track(.notifyToggle(.instant, on: on)) }
    .onChange(of: notifyTrending) { _, on in track(.notifyToggle(.trending, on: on)) }
    .onChange(of: notifyWeekly) { _, on in track(.notifyToggle(.weekly, on: on)) }
  }

  /// Settings > Share anonymous usage. On by default; off stops sending, drops
  /// the queue and deletes the random id (`AnalyticsClient`).
  private var analyticsSection: some View {
    Section {
      Toggle(isOn: Binding(get: { shareUsage }, set: { on in
        shareUsage = on
        AnalyticsClient.shared.setEnabled(on)
      })) {
        Text(t("Chia sẻ số liệu sử dụng ẩn danh", "Share anonymous usage"))
      }
      .tint(Palette.accent)
      .accessibilityIdentifier("settings-analytics-toggle")
    } footer: {
      SettingsFootnote(text: t(
        "Gửi những lượt đếm như mở ứng dụng, mở tin, chia sẻ. Không gửi tên, email, nội dung hay vị trí, và không liên kết với tài khoản. Tắt đi sẽ xóa mã ẩn danh trên máy này.",
        "Sends counts like app opens, stories opened and shares. No name, email, content or location, and nothing tied to an account. Turning it off deletes this phone's anonymous id."))
    }
    .listRowBackground(Palette.muted)
  }

  private var storageSection: some View {
    Section {
      LabeledContent(t("Dung lượng", "Size")) {
        Text(model.storedBytes.map { ByteCountFormatter.string(fromByteCount: Int64($0), countStyle: .file) } ?? "…")
          .font(.inter(14, relativeTo: .callout))
          .foregroundStyle(Palette.mutedForeground)
      }
      .accessibilityIdentifier("settings-cache-size")

      LabeledContent(t("Kiểm tra lần cuối", "Last checked")) {
        lastCheckedAge
      }
      .accessibilityIdentifier("settings-cache-checked")

      Button(t("Xóa bộ nhớ đệm", "Clear cache"), role: .destructive) { confirmingClear = true }
        .accessibilityIdentifier("settings-cache-clear")
        .confirmationDialog(
          t("Xóa nội dung đã lưu?", "Clear stored content?"), isPresented: $confirmingClear, titleVisibility: .visible
        ) {
          Button(t("Xóa bộ nhớ đệm", "Clear cache"), role: .destructive) {
            Task { await model.clearStorage() }
          }
          .accessibilityIdentifier("settings-cache-clear-confirm")
          Button(t("Hủy", "Cancel"), role: .cancel) {}
        } message: {
          Text(t("Bản tin và bài viết đã lưu sẽ bị xóa và tải lại lần sau bạn mở ứng dụng.", "Saved editions and stories are removed and download again the next time you open the app."))
        }
    } header: {
      SettingsHeader(text: t("Nội dung đã lưu", "Stored content"), lang: shown)
    } footer: {
      SettingsFootnote(text: t(
        "Bản tin và bài viết lưu trên iPhone để đọc khi không có mạng. Ứng dụng tải lại khi cần.",
        "Editions and stories saved on this iPhone for offline reading. The app downloads them again when needed."))
    }
    .listRowBackground(Palette.muted)
  }

  private var linksSection: some View {
    Section {
      linkRow(t("Giới thiệu aidr.today", "About aidr.today"), "https://aidr.today/about?lang=\(shown.rawValue)")
      NavigationLink {
        PrivacySettingsScreen(lang: shown)
      } label: {
        Text(t("Quyền riêng tư", "Privacy"))
      }
      .accessibilityIdentifier("settings-privacy")
      Button { contributing = true } label: {
        HStack {
          Text(t("Gợi ý tin", "Suggest a story"))
          Spacer()
        }
        .contentShape(Rectangle())
      }
      .foregroundStyle(Palette.foreground)
      .accessibilityIdentifier("settings-suggest")
      linkRow(t("Hỗ trợ", "Support"), "https://aidr.today/support")
      linkRow("Telegram", shown == .vi ? "https://t.me/aihomnay" : "https://t.me/aidr_today")
    } header: {
      SettingsHeader(text: t("Về AI;DR", "About"), lang: shown)
    } footer: {
      SettingsFootnote(text: t(
        "Tóm tắt và bản dịch do AI viết từ nguồn công khai và có thể sai. Mỗi tin đều có liên kết tới bài gốc.\n\nẢnh của tin tải từ trang của nhà xuất bản, nơi thấy địa chỉ IP của bạn như mọi trang web. Ảnh nhỏ trong danh sách được yêu cầu qua aidr.today.",
        "Summaries and translations are written by AI from public sources and can be wrong. Every story links to the original.\n\nStory pictures load from the publisher's site, which sees your IP address like any website. Small list thumbnails are requested through aidr.today."))
    }
    .listRowBackground(Palette.muted)
  }

  private var resetSection: some View {
    Section {
      Button(t("Khôi phục mặc định", "Reset to defaults")) { prefsStore.reset() }
        .accessibilityIdentifier("settings-reset")
    } footer: {
      SettingsFootnote(text: t("Đưa giao diện, chữ, màu và bố cục về như ban đầu.", "Puts the look, text, colors and layout back as they were."))
    }
    .listRowBackground(Palette.muted)
  }

  private var aboutSection: some View {
    Section {
      LabeledContent(t("Phiên bản", "Version")) {
        Text(versionString)
          .font(.mono(13))
          .foregroundStyle(Palette.mutedForeground)
      }
      .accessibilityIdentifier("settings-version")
    } footer: {
      HStack(spacing: Spacing.sm) {
        Text(";")
          .font(.inter(13, .bold))
          .foregroundStyle(Palette.signalInk)
          .frame(width: 20, height: 20)
          .background(Palette.signal, in: RoundedRectangle(cornerRadius: 4, style: .continuous))
          .accessibilityHidden(true)
        Text("AI;DR · aidr.today")
          .font(.inter(13, .medium, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
      }
      .frame(maxWidth: .infinity)
      .padding(.top, Spacing.lg)
    }
    .listRowBackground(Palette.muted)
  }

  // MARK: Pieces

  @ViewBuilder private var testStatus: some View {
    switch model.test {
    case .sent:
      Text(t("Đã gửi", "Sent")).font(.inter(14, relativeTo: .callout)).foregroundStyle(Palette.mutedForeground)
    case .failed:
      Text(t("Không gửi được", "Could not send")).font(.inter(14, relativeTo: .callout)).foregroundStyle(Palette.mutedForeground)
    case .sending:
      ProgressView()
    case .idle:
      EmptyView()
    }
  }

  /// How old the edition a notification would carry is, counted afresh every minute.
  private var savedEditionAge: some View {
    TimelineView(.everyMinute) { context in
      Group {
        if let updated = model.editionUpdated {
          Text(FreshnessLabel.line(updatedAt: updated, offline: false, lang: shown, now: context.date) ?? "")
        } else {
          Text(t("Chưa có", "None yet"))
        }
      }
      .font(.inter(14, relativeTo: .callout))
      .foregroundStyle(Palette.mutedForeground)
    }
  }

  /// When the server last confirmed the saved feed, counted afresh every minute.
  private var lastCheckedAge: some View {
    TimelineView(.everyMinute) { context in
      Text(model.lastChecked.map { FreshnessLabel.age(of: $0, lang: shown, now: context.date) } ?? t("Chưa có", "Never"))
        .font(.inter(14, relativeTo: .callout))
        .foregroundStyle(Palette.mutedForeground)
    }
  }

  private func linkRow(_ title: String, _ url: String) -> some View {
    Link(destination: URL(string: url)!) {
      HStack {
        Text(title)
        Spacer()
        Image(systemName: "arrow.up.right")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
      }
    }
    .foregroundStyle(Palette.foreground)
  }

  // MARK: State

  /// Flips only once the system has allowed notifications, so the first tap
  /// is what raises the permission alert and nothing else does.
  private var notifyBinding: Binding<Bool> {
    Binding(
      get: { notifyEnabled },
      set: { on in Task { await setNotify(on) } })
  }

  private func setNotify(_ on: Bool) async {
    guard on else {
      notifyEnabled = false
      model.cancel()
      return
    }
    if await model.requestPermission() {
      notifyEnabled = true
      await model.reschedule(lang: shown)
    } else {
      notifyEnabled = false
    }
  }

  /// A reader who turned notifications off in iPhone Settings, or who never
  /// answered the prompt, sees the switch off.
  private func syncAuthorization() async {
    await model.refreshAuthorization()
    if notifyEnabled != model.authorization.keepsSwitchOn(notifyEnabled) {
      notifyEnabled = false
      model.cancel()
    }
  }

  private var timeBinding: Binding<Date> {
    Binding(
      get: {
        Calendar.current.date(bySettingHour: notifyMinutes / 60, minute: notifyMinutes % 60, second: 0, of: Date()) ?? Date()
      },
      set: { date in
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        notifyMinutes = NotifyPrefs.clamp((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
      })
  }

  private var versionString: String {
    let info = Bundle.main.infoDictionary
    let version = info?["CFBundleShortVersionString"] as? String ?? "0"
    let build = info?["CFBundleVersion"] as? String ?? "0"
    return "\(version) (\(build))"
  }

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}
