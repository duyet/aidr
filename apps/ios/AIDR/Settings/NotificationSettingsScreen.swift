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
        daySection
        kindsSection
        hoursSection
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
    SettingsGroup(footer: permissionNote) {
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
    }
  }

  private var permissionNote: String? {
    if model.authorization == .denied {
      return t("Thông báo đang tắt cho AI;DR trong Cài đặt của iPhone.", "Notifications are off for AI;DR in iPhone Settings.")
    }
    guard !notifyEnabled else { return nil }
    return t("iPhone sẽ hỏi quyền khi bạn bật lần đầu.", "iPhone asks for permission the first time you turn this on.")
  }

  private var window: NotifyWindow {
    NotifyWindow(
      hours: hoursBinding.wrappedValue, customStart: notifyWindowStart, customEnd: notifyWindowEnd,
      weekdaysOnly: notifyWeekdays)
  }

  private var daySection: some View {
    SettingsGroup(header: t("Một ngày của bạn", "Your day")) {
      DayBar(
        day: NotifyDay(window: window, daily: notifyDaily ? notifyMinutes : nil, trending: notifyTrending),
        note: hoursFootnote, lang: shown)
    }
  }

  private var kindsSection: some View {
    SettingsGroup(footer: t(
      "Bản tin hằng ngày kèm tin nổi bật nhất và ảnh. Tin Trending là những tin kênh Telegram AI;DR đăng trong ngày. Bản tin tuần báo khi số tuần trước đã ra.",
      "The daily edition comes with the top story and its picture. Trending stories are the ones the AI;DR Telegram channel posts during the day. The weekly edition tells you when last week's issue is out.")
    ) {
      HStack(spacing: Spacing.sm) {
        Text(t("Bản tin hằng ngày", "Daily edition"))
        Spacer(minLength: Spacing.sm)
        if notifyDaily {
          DatePicker(t("Giờ nhận", "Time"), selection: minutesBinding($notifyMinutes), displayedComponents: .hourAndMinute)
            .labelsHidden()
            .accessibilityIdentifier("settings-notify-time")
        }
        Toggle(t("Bản tin hằng ngày", "Daily edition"), isOn: $notifyDaily)
          .labelsHidden()
          .tint(Palette.accent)
          .accessibilityIdentifier("settings-notify-daily")
      }
      if notifyDaily {
        toggle(t("Báo ngay khi có bản mới", "Also as soon as it's out"), $notifyEditionReady, id: "settings-notify-ready")
      }
      toggle(t("Tin Trending", "Trending stories"), $notifyTrending, id: "settings-notify-trending")
      toggle(t("Bản tin tuần", "Weekly edition"), $notifyWeekly, id: "settings-notify-weekly")
    }
  }

  private var hoursSection: some View {
    SettingsGroup {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(t("Giờ nhận", "Hours"))
        Picker(t("Giờ nhận", "Hours"), selection: hoursBinding) {
          Text(t("Mọi lúc", "Any time")).tag(NotifyHours.anytime)
          Text(t("Sáng", "Morning")).tag(NotifyHours.morning)
          Text(t("Ngày", "Day")).tag(NotifyHours.day)
          Text(t("Tối", "Evening")).tag(NotifyHours.evening)
          Text(t("Tự chọn", "Custom")).tag(NotifyHours.custom)
        }
        .pickerStyle(.segmented)
        .labelsHidden()
        .accessibilityIdentifier("settings-notify-hours")
      }
      .padding(.vertical, Spacing.xs)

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

      toggle(t("Chỉ ngày thường", "Weekdays only"), $notifyWeekdays, id: "settings-notify-weekdays")
    }
  }

  private var savedSection: some View {
    SettingsGroup(footer: savedFootnote) {
      LabeledContent(t("Bản tin đã lưu", "Saved edition")) {
        savedEditionAge
      }
      .accessibilityIdentifier("settings-edition-age")
    }
  }

  private func toggle(_ title: String, _ isOn: Binding<Bool>, id: String) -> some View {
    Toggle(title, isOn: isOn)
      .tint(Palette.accent)
      .accessibilityIdentifier(id)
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
    SettingsGroup {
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
      set: { on in Task { _ = await model.setNotify(on, lang: shown) } })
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

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}

/// Midnight to midnight: when AI;DR writes, and when it stays quiet.
private struct DayBar: View {
  let day: NotifyDay
  let note: String
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      GeometryReader { box in
        let minute = box.size.width / CGFloat(NotifyDay.length)
        ZStack(alignment: .leading) {
          Palette.background
          ForEach(day.quiet, id: \.lowerBound) { range in
            Palette.foreground.opacity(0.22)
              .frame(width: CGFloat(range.count) * minute)
              .offset(x: CGFloat(range.lowerBound) * minute)
          }
          if let trending = day.trending { mark(Palette.background).offset(x: x(trending, minute, box.size.width)) }
          if let daily = day.daily { mark(Palette.signal).offset(x: x(daily, minute, box.size.width)) }
        }
      }
      .frame(height: 30)
      .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
      .overlay { RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(Palette.border, lineWidth: 1) }
      HStack {
        ForEach([0, 6, 12, 18, 24], id: \.self) { hour in
          Text("\(hour):00")
          if hour < 24 { Spacer(minLength: 0) }
        }
      }
      .monospacedDigit()
      ViewThatFits(in: .horizontal) {
        HStack(spacing: Spacing.md) { legend }
        VStack(alignment: .leading, spacing: Spacing.xs) { legend }
      }
      Text(note)
    }
    .font(.inter(12.5, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .padding(.vertical, Spacing.xs)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(note)
    .accessibilityIdentifier("settings-notify-day")
  }

  @ViewBuilder private var legend: some View {
    if day.daily != nil { key(Palette.signal, t("Bản tin", "Daily edition")) }
    if day.trending != nil { key(Palette.background, t("Ví dụ tin Trending", "A trending story, as an example")) }
    if !day.quiet.isEmpty { key(Palette.foreground.opacity(0.22), t("Im lặng", "Quiet")) }
  }

  private func key(_ color: Color, _ text: String) -> some View {
    HStack(spacing: 5) {
      mark(color).frame(height: 20)
      Text(text).fixedSize()
    }
  }

  private func mark(_ color: Color) -> some View {
    Capsule()
      .fill(color)
      .overlay { Capsule().strokeBorder(Palette.foreground.opacity(0.55), lineWidth: 1) }
      .frame(width: 6)
      .padding(.vertical, 4)
  }

  /// The mark is centered on its minute and stays inside the bar.
  private func x(_ at: Int, _ minute: CGFloat, _ width: CGFloat) -> CGFloat {
    min(max(CGFloat(at) * minute - 3, 2), width - 8)
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
