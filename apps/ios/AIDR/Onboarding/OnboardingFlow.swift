import AIDRKit
import SwiftUI
import UIKit

enum OnboardingStep: Int, CaseIterable {
  case language, interests, look, brief
}

struct OnboardingFlow: View {
  @Bindable var store: ReaderPrefsStore
  var start: OnboardingStep = .language
  var interestsOnly: Bool = false
  let close: (OnboardingState) -> Void

  @State private var step: OnboardingStep
  @State private var original: ReaderPrefs? = nil
  @State private var model = SettingsModel()
  @State private var asking = false
  @State private var denied = false
  @State private var deck = TasteDeckLoader()
  @State private var testing = false
  @AppStorage(SettingsKey.notifyEnabled) private var notifyEnabled = false
  @AppStorage(SettingsKey.notifyDaily) private var notifyDaily = true
  @AppStorage(SettingsKey.notifyMinutes) private var notifyMinutes = NotifyPrefs.defaultMinutes

  init(
    store: ReaderPrefsStore, start: OnboardingStep = .language, interestsOnly: Bool = false,
    close: @escaping (OnboardingState) -> Void
  ) {
    self.store = store
    self.start = start
    self.interestsOnly = interestsOnly
    self.close = close
    _step = State(initialValue: start)
  }

  private var prefs: ReaderPrefs { store.prefs }
  private var lang: Lang { prefs.language.resolve() }
  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    VStack(spacing: 0) {
      topBar
      ScrollView {
        page
          .id(step)
          .transition(
            Motion.enabled
              ? AnyTransition.asymmetric(insertion: .move(edge: .trailing).combined(with: .opacity), removal: .opacity)
              : AnyTransition.identity)
          .padding(.horizontal, Spacing.xl)
          .padding(.top, Spacing.md)
          .padding(.bottom, Spacing.xl)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      .scrollBounceBehavior(.basedOnSize)
      bottomBar
    }
    .font(.inter(16, relativeTo: .body))
    .foregroundStyle(Palette.foreground)
    .tint(Palette.accent)
    .aidrReadingColumn(fills: true)
    .background(Palette.background.ignoresSafeArea())
    .environment(\.locale, lang.locale)
    .preferredColorScheme(prefs.appearance.colorScheme)
    .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    .onAppear { if original == nil { original = store.prefs } }
    .task(id: lang) { await deck.load(lang: lang) }
    .fullScreenCover(isPresented: $testing) {
      TasteTestView(
        stories: deck.deck, lang: lang,
        onDone: { profile, interests in
          store.prefs.interests = interests
          LearnedTaste.shared.replace(profile)
          testing = false
        },
        onClose: { testing = false })
    }
  }

  // MARK: Chrome

  private var topBar: some View {
    HStack {
      Button {
        if interestsOnly { close(.finished) } else { go(OnboardingStep(rawValue: step.rawValue - 1)) }
      } label: {
        Image(systemName: "chevron.left")
          .font(.system(size: 18, weight: .semibold))
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .opacity(interestsOnly || step != .language ? 1 : 0)
      .disabled(!interestsOnly && step == .language)
      .accessibilityLabel(t("Quay lại", "Back"))
      .accessibilityIdentifier("onboarding-back")
      Spacer()
      if !interestsOnly {
        HStack(spacing: 6) {
          ForEach(OnboardingStep.allCases, id: \.self) { item in
            Capsule()
              .fill(item.rawValue <= step.rawValue ? Palette.foreground : Palette.border)
              .frame(width: 22, height: 4)
          }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(t("Bước \(step.rawValue + 1) trên 4", "Step \(step.rawValue + 1) of 4"))
      }
      Spacer()
      if interestsOnly {
        Color.clear.frame(width: 44, height: 44)
      } else {
        Button(t("Bỏ qua", "Skip")) { skip() }
          .font(.inter(16, .medium, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .frame(minWidth: 44, minHeight: 44)
          .accessibilityIdentifier("onboarding-skip")
      }
    }
    .padding(.horizontal, Spacing.md)
  }

  @ViewBuilder private var bottomBar: some View {
    VStack(spacing: Spacing.xs) {
      if interestsOnly {
        primary(t("Xong", "Done"), id: "onboarding-interests-done") { close(.finished) }
      } else if step == .brief {
        if notifyEnabled {
          primary(t("Xong", "Done"), id: "onboarding-done") { Task { await saveTime() } }
        } else if denied {
          primary(t("Bắt đầu đọc", "Start reading"), id: "onboarding-done") { close(.finished) }
        } else {
          // Not .disabled: the dimmed label turns black on a dark capsule in dark mode.
          // The guard keeps a second tap from asking twice.
          primary(t("Nhắc tôi lúc \(timeText)", "Remind me at \(timeText)"), id: "onboarding-remind") {
            guard !asking else { return }
            Task { await remind() }
          }
          Button(t("Để sau", "Not now")) { close(.finished) }
            .font(.inter(16, .medium, relativeTo: .body))
            .foregroundStyle(Palette.foreground)
            .frame(maxWidth: .infinity, minHeight: 44)
            .accessibilityIdentifier("onboarding-not-now")
        }
      } else {
        primary(t("Tiếp tục", "Continue"), id: "onboarding-continue") {
          go(OnboardingStep(rawValue: step.rawValue + 1))
        }
      }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.md)
  }

  private func primary(_ title: String, id: String, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Text(title)
        .font(.inter(17, .semibold, relativeTo: .body))
        .foregroundStyle(Palette.primaryForeground)
        .frame(maxWidth: .infinity, minHeight: 52)
        .background(Palette.primary, in: Capsule())
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier(id)
  }

  @ViewBuilder private var page: some View {
    switch step {
    case .language: languagePage
    case .interests: interestsPage
    case .look: lookPage
    case .brief: briefPage
    }
  }

  private func title(_ text: String, id: String) -> some View {
    Text(text)
      .font(.headline(30, .semibold, relativeTo: .largeTitle))
      .tracking(-0.4)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier(id)
  }

  private func lead(_ text: String) -> some View {
    Text(text)
      .font(.inter(16, relativeTo: .body))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
  }

  private func label(_ text: String) -> some View {
    Text(text)
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
      .padding(.top, Spacing.md)
  }

  private func footnote(_ text: String) -> some View {
    Text(text)
      .font(.inter(13, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
      .fixedSize(horizontal: false, vertical: true)
  }

  // MARK: Language

  private var languagePage: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      BrandMark(size: 28)
      title(t("Tin AI, đọc trong năm phút", "AI news, read in five minutes"), id: "onboarding-language")
      lead(t(
        "Bốn bước để chỉnh AI;DR. Đổi lại trong Cài đặt.",
        "Four quick choices make AI;DR yours. Change any of them later in Settings."))
      label(t("Ngôn ngữ", "Language"))
      ForEach([ReaderLanguage.en, .vi, .system], id: \.self) { option in
        choiceRow(
          LanguageSettingsScreen.name(option, in: lang),
          detail: option == .system
            ? "\(DeviceName.en): " + (ReaderLanguage.system.resolve() == .vi ? "Tiếng Việt" : "English") : nil,
          selected: prefs.language == option, id: "onboarding-language-\(option.rawValue)"
        ) {
          store.prefs.language = option
        }
      }
      footnote(t(
        "Tin, ứng dụng và thông báo đổi cùng lúc. Tiếng Việt và tiếng Anh không thay thế nhau.",
        "Stories, the app and notifications switch together. English and Vietnamese never stand in for each other."))
    }
  }

  private func choiceRow(
    _ text: String, detail: String?, selected: Bool, id: String, choose: @escaping () -> Void
  ) -> some View {
    Button(action: choose) {
      HStack {
        VStack(alignment: .leading, spacing: 2) {
          Text(text).font(.inter(17, relativeTo: .body))
          if let detail {
            Text(detail)
              .font(.inter(14, relativeTo: .callout))
              .foregroundStyle(Palette.mutedForeground)
          }
        }
        Spacer()
        if selected {
          Image(systemName: "checkmark")
            .font(.system(size: 15, weight: .semibold))
            .foregroundStyle(Palette.accent)
            .accessibilityHidden(true)
        }
      }
      .padding(Spacing.lg)
      .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
      .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
          .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2 : 1)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier(id)
  }

  // MARK: Interests

  private var interestsPage: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      title(t("Bạn theo dõi gì?", "What do you follow?"), id: "onboarding-interests")
      lead(t(
        "Chọn một hoặc nhiều chủ đề, hoặc bỏ trống. Tin về các chủ đề đó được đưa lên trước. Đổi lại ở menu chủ đề trên Hôm nay hoặc trong Cài đặt.",
        "Pick any, or none. Stories on these topics move up for you. Change them any time from Today's topic menu or Settings."))
      if !deck.deck.isEmpty { tasteTestRow }
      label(t("Chọn theo nghề", "Start from your role"))
      FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.sm) {
        ForEach(ReaderRole.allCases) { role in
          roleChip(role)
        }
      }
      LazyVGrid(columns: [GridItem(.flexible(), spacing: Spacing.sm), GridItem(.flexible(), spacing: Spacing.sm)], spacing: Spacing.sm) {
        ForEach(ReaderInterest.allCases) { interest in
          interestTile(interest)
        }
      }
      .padding(.top, Spacing.xs)
      footnote(InterestsSettingsScreen.explainer(lang))
      if interestsOnly { InterestsReplayExtras(store: store, lang: lang, close: close) }
    }
  }

  private var tasteTestRow: some View {
    Button {
      testing = true
    } label: {
      HStack(spacing: Spacing.md) {
        Image(systemName: "sparkles")
          .font(.system(size: 20, weight: .medium))
          .foregroundStyle(Palette.accent)
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 2) {
          Text(t("Thử gu đọc", "Take the taste test"))
            .font(.inter(16, .semibold, relativeTo: .body))
          Text(t(
            "Khoảng 30 giây. Thích hoặc ẩn vài tin hôm nay.",
            "About 30 seconds. Like or hide a few of today's stories."))
            .font(.inter(13, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
            .fixedSize(horizontal: false, vertical: true)
        }
        Spacer()
        Image(systemName: "chevron.right")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
      }
      .padding(Spacing.lg)
      .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
      .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: Radius.picture, style: .continuous).strokeBorder(Palette.border, lineWidth: 1)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityIdentifier(interestsOnly ? "settings-redo-taste" : "onboarding-taste-test")
  }

  private func roleChip(_ role: ReaderRole) -> some View {
    let selected = prefs.interests == Set(role.interests)
    return Button {
      store.prefs.interests = Set(role.interests)
    } label: {
      Text(role.title(lang))
        .font(.inter(14, .medium, relativeTo: .subheadline))
        .foregroundStyle(selected ? Palette.primaryForeground : Palette.foreground)
        .padding(.horizontal, Spacing.lg)
        .frame(minHeight: 44)
        .background(selected ? Palette.primary : Palette.card, in: Capsule())
        .overlay { Capsule().strokeBorder(Palette.border, lineWidth: 1) }
        .contentShape(Capsule())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("onboarding-role-\(role.rawValue)")
  }

  private func interestTile(_ interest: ReaderInterest) -> some View {
    InterestTile(
      interest: interest, selected: prefs.interests.contains(interest), lang: lang,
      identifier: "onboarding-interest-\(interest.rawValue)"
    ) {
      store.prefs.interests.formSymmetricDifference([interest])
    }
  }

  // MARK: Look

  private var lookPage: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      title(t("Chỉnh cho dễ đọc", "Make it easy to read"), id: "onboarding-look")
      preview
        .padding(.top, Spacing.xs)
      label(t("Giao diện", "Appearance"))
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.sm), count: 4), spacing: Spacing.md) {
        ForEach(LookSettingsScreen.looks, id: \.value) { look in
          lookButton(look)
        }
      }
      label(t("Màu nhấn", "Accent"))
      HStack {
        ForEach(LookSettingsScreen.accents, id: \.value) { item in
          accentButton(item.value, name: t(item.vi, item.en), fill: item.fill, ink: item.ink)
        }
      }
      label(t("Cỡ chữ", "Text size"))
      textSize
    }
  }

  private var preview: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      HStack(spacing: 6) {
        Circle().fill(Palette.topic(Topic.color(forCategory: "Research"))).frame(width: 7, height: 7)
        Text(t("Nghiên cứu · arXiv · 2 giờ", "Research · arXiv · 2h"))
          .font(.inter(12.5, .medium, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
        Spacer()
        BrandMark(size: 18)
      }
      Text(t(
        "Model 8B chỉ kém 2 điểm so với hệ thống lớn gấp mười lần",
        "An 8B model came within 2 points of systems ten times its size"))
        .font(.headline(20, .semibold, relativeTo: .title3))
        .fixedSize(horizontal: false, vertical: true)
      Text(t("Theo nhóm tác giả, mô hình chạy được trên GPU của một laptop.", "It runs on one laptop GPU, the authors say."))
        .font(.inter(15, relativeTo: .body))
        .foregroundStyle(Palette.body)
        .fixedSize(horizontal: false, vertical: true)
      Text(t("Đọc bài gốc", "Read the original"))
        .font(.inter(14, .medium, relativeTo: .callout))
        .foregroundStyle(Palette.accent)
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: Radius.picture, style: .continuous).strokeBorder(Palette.border, lineWidth: 1)
    }
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("onboarding-preview")
  }

  private func lookButton(_ look: LookSettingsScreen.Look) -> some View {
    let selected = prefs.appearance == look.value
    return Button {
      store.prefs.appearance = look.value
    } label: {
      VStack(spacing: 4) {
        ZStack {
          if look.value == .system {
            LinearGradient(
              stops: [
                .init(color: Color(hex: "#ffffff"), location: 0.5),
                .init(color: Color(hex: "#1f1e1d"), location: 0.5),
              ], startPoint: .topLeading, endPoint: .bottomTrailing)
          } else {
            look.fill
          }
          Text("Aa")
            .font(.inter(16, .semibold))
            .foregroundStyle(look.value == .system ? Color(hex: "#8a8880") : look.ink)
        }
        .frame(height: 46)
        .clipShape(RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
        .overlay {
          RoundedRectangle(cornerRadius: Radius.picture, style: .continuous)
            .strokeBorder(selected ? Palette.accent : Palette.border, lineWidth: selected ? 2.5 : 1)
        }
        Text(t(look.vi, look.en))
          .font(.inter(12, selected ? .semibold : .medium, relativeTo: .caption))
          .foregroundStyle(selected ? Palette.foreground : Palette.mutedForeground)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(t(look.vi, look.en))
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("onboarding-appearance-\(look.value.rawValue)")
  }

  private func accentButton(_ value: ReaderAccent, name: String, fill: String, ink: String) -> some View {
    let selected = prefs.accent == value
    return Button {
      store.prefs.accent = value
    } label: {
      Circle()
        .fill(Color(hex: fill))
        .frame(width: 40, height: 40)
        .overlay {
          if selected {
            Image(systemName: "checkmark")
              .font(.system(size: 15, weight: .bold))
              .foregroundStyle(Color(hex: ink))
          }
        }
        .overlay { Circle().strokeBorder(Palette.border, lineWidth: 1) }
        .padding(3)
        .overlay { if selected { Circle().strokeBorder(Color(hex: fill), lineWidth: 2) } }
    }
    .buttonStyle(.plain)
    .frame(maxWidth: .infinity)
    .accessibilityLabel(name)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("onboarding-accent-\(value.rawValue)")
  }

  private var textSize: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Toggle(isOn: Binding(
        get: { prefs.textSize == .system },
        set: { store.prefs.textSize = $0 ? .system : .nearest(to: UIApplication.shared.preferredContentSizeCategory) }
      )) {
        Text(t("Theo \(DeviceName.en)", "Match \(DeviceName.en)"))
      }
      .tint(Palette.accent)
      .accessibilityIdentifier("onboarding-text-system")
      if prefs.textSize != .system {
        HStack(spacing: Spacing.md) {
          Text("A").font(.inter(13, .semibold, relativeTo: .caption)).foregroundStyle(Palette.mutedForeground)
          Slider(
            value: Binding(
              get: { Double(ReaderTextSize.fixedSteps.firstIndex(of: prefs.textSize) ?? 0) },
              set: { value in
                let steps = ReaderTextSize.fixedSteps
                store.prefs.textSize = steps[min(max(Int(value.rounded()), 0), steps.count - 1)]
              }),
            in: 0...Double(ReaderTextSize.fixedSteps.count - 1), step: 1
          )
          .accessibilityLabel(t("Cỡ chữ", "Text size"))
          .accessibilityIdentifier("onboarding-text-size")
          Text("A").font(.inter(24, .semibold, relativeTo: .title2)).foregroundStyle(Palette.mutedForeground)
        }
      }
    }
  }

  // MARK: Daily brief

  private var briefPage: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Image(systemName: "bell.badge")
        .font(.system(size: 28, weight: .medium))
        .foregroundStyle(Palette.accent)
        .frame(width: 60, height: 60)
        .background(Palette.muted, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .accessibilityHidden(true)
      title(t("Nhận bản tin mỗi sáng", "Get the brief each morning"), id: "onboarding-brief")
      lead(t(
        "Mỗi ngày một thông báo kèm tin nổi bật nhất. Không huy hiệu, không chuỗi ngày, không gì khác.",
        "One notification a day with the top story. No badges, no streaks, nothing else."))
      DatePicker(t("Giờ nhận", "Time"), selection: timeBinding, displayedComponents: .hourAndMinute)
        .datePickerStyle(.wheel)
        .labelsHidden()
        .frame(maxWidth: .infinity)
        .accessibilityIdentifier("onboarding-time")
      footnote(briefNote)
        .accessibilityIdentifier("onboarding-brief-note")
    }
  }

  private var briefNote: String {
    if notifyEnabled {
      return t(
        "Thông báo đang bật. Bấm Xong để lưu giờ mới. Đổi hoặc tắt trong Cài đặt > Thông báo.",
        "Notifications are on. Done saves the new time. Change or turn them off in Settings > Notifications.")
    }
    if denied {
      return t(
        "Thông báo đang tắt cho AI;DR trong Cài đặt của \(DeviceName.en). Bật lại trong Cài đặt > Thông báo.",
        "Notifications are off for AI;DR in \(DeviceName.en) Settings. You can turn them on later in Settings > Notifications.")
    }
    return t(
      "\(DeviceName.en) chỉ hỏi quyền khi chạm Nhắc tôi. Đổi giờ hoặc tắt trong Cài đặt.",
      "\(DeviceName.en) asks for permission only if you tap Remind me. Change the time or turn it off in Settings any time.")
  }

  private var timeText: String {
    let time = Calendar.current.date(bySettingHour: notifyMinutes / 60, minute: notifyMinutes % 60, second: 0, of: Date())
    return time?.formatted(.dateTime.hour().minute().locale(lang.locale)) ?? ""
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

  // MARK: Actions

  private func go(_ next: OnboardingStep?) {
    guard let next else { return }
    withAnimation(Motion.spring) { step = next }
  }

  private func skip() {
    if var original {
      original.interests = store.prefs.interests
      store.prefs = original
    }
    close(.skipped)
  }

  private func remind() async {
    asking = true
    defer { asking = false }
    notifyDaily = true
    if await model.requestPermission() {
      notifyEnabled = true
      track(.notifyToggle(.daily, on: true))
      await model.reschedule(lang: lang)
      close(.finished)
    } else {
      denied = true
    }
  }

  private func saveTime() async {
    await model.reschedule(lang: lang)
    close(.finished)
  }
}

/// The interests step opened again from Settings. The tiles stay the onboarding ones.
/// Only-my-topics, daily picks and the learned taste stay on this same screen.
private struct InterestsReplayExtras: View {
  @Bindable var store: ReaderPrefsStore
  let lang: Lang
  let close: (OnboardingState) -> Void

  @Environment(AppState.self) private var app
  @State private var deck = TasteDeckLoader()

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Toggle(t("Chỉ chủ đề của tôi", "Only my topics"), isOn: $store.prefs.onlyMyTopics)
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-only-my-topics")
      Text(t(
        "Các danh sách tin ở Hôm nay chỉ còn các chủ đề đã chọn. Bản tin vẫn giống với mọi người, và Feed không đổi.",
        "Today’s story lists keep only the topics you picked. The brief stays the same for everyone, and Feed does not change."))
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)

      ForEach(DailyPick.allCases) { pick in
        Button {
          app.showSettings = false
          app.routeRequest = pick.route
          close(.finished)
        } label: {
          HStack(spacing: Spacing.md) {
            Image(systemName: pick.symbol)
              .font(.system(size: 16, weight: .medium))
              .frame(width: 24)
              .accessibilityHidden(true)
            Text(pick.title(lang))
            Spacer()
            Image(systemName: "chevron.right")
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityHidden(true)
          }
          .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(Palette.foreground)
        .accessibilityIdentifier("settings-daily-pick-\(pick.rawValue)")
      }

      if hiddenCount > 0 {
        Button(unhideTitle) { LearnedTaste.shared.unhideAll(known: deck.stories) }
          .foregroundStyle(Palette.accent)
          .accessibilityIdentifier("settings-unhide-stories")
      }
      Button(t("Xóa những gì AI;DR đã học", "Reset what AI;DR learned")) { LearnedTaste.shared.reset() }
        .foregroundStyle(Palette.accent)
        .accessibilityIdentifier("settings-reset-taste")
    }
    .padding(.top, Spacing.lg)
    .task(id: lang) { await deck.load(lang: lang) }
  }

  private var hiddenCount: Int { LearnedTaste.shared.profile.hidden.count }

  private var unhideTitle: String {
    let count = hiddenCount
    return t("Bỏ ẩn \(count) tin", "Unhide \(count) \(count == 1 ? "story" : "stories")")
  }
}
