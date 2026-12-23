import AIDRKit
import SwiftUI

struct NotificationSettingsScreen: View {
  let model: SettingsModel

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @Environment(\.openURL) private var openURL
  @AppStorage(SettingsKey.notifyEnabled) private var notifyEnabled = false
  @AppStorage(SettingsKey.notifyMinutes) private var notifyMinutes = NotifyPrefs.defaultMinutes
  @AppStorage(SettingsKey.notifyDaily) private var notifyDaily = true
  @AppStorage(SettingsKey.notifyEditionReady) private var notifyEditionReady = true
  @AppStorage(SettingsKey.notifyTrending) private var notifyTrending = true
  @AppStorage(SettingsKey.notifyWeekly) private var notifyWeekly = true
  @AppStorage(SettingsKey.notifyHours) private var notifyHours = NotifyHours.anytime.rawValue
  @AppStorage(SettingsKey.notifyWindowStart) private var notifyWindowStart = NotifyWindow.defaultCustomStart
  @AppStorage(SettingsKey.notifyWindowEnd) private var notifyWindowEnd = NotifyWindow.defaultCustomEnd
  @AppStorage(SettingsKey.notifyWeekdays) private var notifyWeekdays = false
  // @AppStorage so the footnote follows the server's answer.
  @AppStorage(SettingsKey.pushSending) private var pushSending = ""

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      permissionSection
      if notifyEnabled {
        hoursSection
        dailySection
        otherSection
      }
      savedSection
      #if DEBUG
      if notifyEnabled, !AppStoreFixture.isRequested, !AppStoreFixture.liveRequested {
        testSection
      }
      #endif
    }
    .modifier(SettingsPage(title: t("Thông báo", "Notifications"), done: t("Xong", "Done")))
    .onChange(of: notifyDaily) { _, on in
      track(.notifyToggle(.daily, on: on))
      Task { await model.reschedule(lang: shown) }
    }
    .onChange(of: notifyEditionReady) { _, on in track(.notifyToggle(.instant, on: on)) }
    .onChange(of: notifyTrending) { _, on in track(.notifyToggle(.trending, on: on)) }
    .onChange(of: notifyWeekly) { _, on in track(.notifyToggle(.weekly, on: on)) }
    .onChange(of: notifyMinutes) {
      Task { await model.reschedule(lang: shown) }
    }
    .onChange(of: notifyHours) { Task { await model.reschedule(lang: shown) } }
    .onChange(of: notifyWindowStart) { Task { await model.reschedule(lang: shown) } }
    .onChange(of: notifyWindowEnd) { Task { await model.reschedule(lang: shown) } }
    .onChange(of: notifyWeekdays) { Task { await model.reschedule(lang: shown) } }
  }

  // MARK: Sections

  private var permissionSection: some View {
    Section {
      Toggle(isOn: notifyBinding) {
        Text(t("Cho phép thông báo", "Allow notifications"))
      }
      .tint(Palette.accent)
      .accessibilityIdentifier("settings-notify-toggle")

      if model.authorization == .denied {
        Button(t("Mở Cài đặt của iPhone", "Open iPhone Settings")) {
          if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
        }
        .accessibilityIdentifier("settings-open-system")
      }
    } footer: {
      if model.authorization == .denied {
        SettingsFootnote(text: t("Thông báo đang tắt cho AI;DR trong Cài đặt của iPhone.", "Notifications are off for AI;DR in iPhone Settings."))
      } else if !notifyEnabled {
        SettingsFootnote(text: t("iPhone sẽ hỏi quyền khi bạn bật lần đầu.", "iPhone asks for permission the first time you turn this on."))
      }
    }
    .listRowBackground(Palette.muted)
  }

  private var hoursSection: some View {
    Section {
      Picker(t("Giờ nhận", "Hours"), selection: hoursBinding) {
        Text(t("Mọi lúc", "Any time")).tag(NotifyHours.anytime)
        Text(t("Buổi sáng", "Morning")).tag(NotifyHours.morning)
        Text(t("Ban ngày", "Day")).tag(NotifyHours.day)
        Text(t("Buổi tối", "Evening")).tag(NotifyHours.evening)
        Text(t("Tự chọn", "Custom")).tag(NotifyHours.custom)
      }
      .accessibilityIdentifier("settings-notify-hours")

      if hoursBinding.wrappedValue == .custom {
        DatePicker(selection: minutesBinding($notifyWindowStart), displayedComponents: .hourAndMinute) {
          Text(t("Từ", "From"))
        }
        .accessibilityIdentifier("settings-notify-from")
        DatePicker(selection: minutesBinding($notifyWindowEnd), displayedComponents: .hourAndMinute) {
          Text(t("Đến", "Until"))
        }
        .accessibilityIdentifier("settings-notify-until")
      }

      Toggle(isOn: $notifyWeekdays) {
        Text(t("Chỉ ngày thường", "Weekdays only"))
      }
      .tint(Palette.accent)
      .accessibilityIdentifier("settings-notify-weekdays")
    } header: {
      SettingsHeader(text: t("Khi nào", "When"), lang: shown)
    } footer: {
      SettingsFootnote(text: hoursFootnote)
    }
    .listRowBackground(Palette.muted)
  }

  private var dailySection: some View {
    Section {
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
    } header: {
      SettingsHeader(text: t("Bản tin hằng ngày", "Daily edition"), lang: shown)
    } footer: {
      SettingsFootnote(text: t(
        "Đến vào giờ bạn chọn, kèm tin nổi bật nhất và ảnh. Bật “Báo ngay khi có bản mới” để nhận thêm một thông báo khi bản mới vừa ra.",
        "Arrives at the time you pick, with the top story and its picture. “Also as soon as it's out” adds a banner when a new edition appears."))
    }
    .listRowBackground(Palette.muted)
  }

  private var otherSection: some View {
    Section {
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
    } header: {
      SettingsHeader(text: t("Trong ngày và tuần", "During the day and week"), lang: shown)
    } footer: {
      SettingsFootnote(text: t(
        "Tin Trending là những tin kênh Telegram AI;DR đăng trong ngày. Bản tin tuần báo khi số tuần trước đã ra.",
        "Trending stories are the ones the AI;DR Telegram channel posts during the day. The weekly edition tells you when last week's issue is out."))
    }
    .listRowBackground(Palette.muted)
  }

  private var savedSection: some View {
    Section {
      LabeledContent(t("Bản tin đã lưu", "Saved edition")) {
        savedEditionAge
      }
      .accessibilityIdentifier("settings-edition-age")
    } header: {
      SettingsHeader(text: t("Trên iPhone này", "On this iPhone"), lang: shown)
    } footer: {
      SettingsFootnote(text: savedFootnote)
    }
    .listRowBackground(Palette.muted)
  }

  private var savedFootnote: String {
    if notifyEnabled, pushSending.split(separator: ",").contains("trending") {
      return t(
        "Tin Trending đến dưới dạng thông báo đẩy. Bản tin hằng ngày và bản tin tuần vẫn là thông báo cục bộ: ứng dụng chỉ thấy tin mới khi bạn mở nó hoặc khi iPhone làm mới nền, nên thông báo có thể đến muộn.",
        "Trending stories arrive as push notifications. The daily and weekly editions are still local: the app only sees news when you open it or when iPhone refreshes it in the background, so those can arrive late.")
    }
    return t(
      "Thông báo lấy tin từ bản đã lưu. Đây không phải thông báo đẩy tức thì: ứng dụng chỉ thấy tin mới khi bạn mở nó hoặc khi iPhone làm mới nền, nên thông báo có thể đến muộn.",
      "A notification shows the saved edition. These are not instant push notifications: the app only sees news when you open it or when iPhone refreshes it in the background, so a banner can arrive late.")
  }

  #if DEBUG
  private var testSection: some View {
    Section {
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
    .listRowBackground(Palette.muted)
  }
  #endif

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

  // MARK: State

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

  private var hoursBinding: Binding<NotifyHours> {
    Binding(
      get: { NotifyHours(rawValue: notifyHours) ?? .anytime },
      set: { notifyHours = $0.rawValue })
  }

  private func minutesBinding(_ minutes: Binding<Int>) -> Binding<Date> {
    Binding(
      get: {
        Calendar.current.date(bySettingHour: minutes.wrappedValue / 60, minute: minutes.wrappedValue % 60, second: 0, of: Date())
          ?? Date()
      },
      set: { date in
        let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
        minutes.wrappedValue = NotifyPrefs.clamp((parts.hour ?? 0) * 60 + (parts.minute ?? 0))
      })
  }

  private var hoursFootnote: String {
    let window = NotifyWindow(
      hours: hoursBinding.wrappedValue, customStart: notifyWindowStart, customEnd: notifyWindowEnd,
      weekdaysOnly: notifyWeekdays)
    let range: String
    if let bounds = window.bounds {
      let from = clock(bounds.start)
      let until = clock(bounds.end)
      if bounds.start > bounds.end {
        range = t(
          "Từ \(from) đến \(until) hôm sau. Ngoài khoảng này thì đợi.",
          "From \(from) until \(until) the next day. Anything outside waits.")
      } else {
        range = t(
          "Từ \(from) đến \(until). Ngoài khoảng này thì đợi.",
          "From \(from) until \(until). Anything outside waits.")
      }
    } else {
      range = t("Có thể đến mọi giờ.", "Banners can arrive at any hour.")
    }
    guard notifyWeekdays else { return range }
    return range + t(" Thứ Bảy và Chủ Nhật im lặng.", " Saturday and Sunday stay quiet.")
  }

  private func clock(_ minutes: Int) -> String {
    let date = Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: Date()) ?? Date()
    return date.formatted(.dateTime.hour().minute().locale(shown.locale))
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

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}
