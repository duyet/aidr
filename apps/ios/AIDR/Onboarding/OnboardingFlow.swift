import AIDRKit
import SwiftUI
import UIKit

/// The four steps of the first-launch setup, in order.
enum OnboardingStep: Int, CaseIterable {
  case language, interests, look, brief
}

/// The first-launch setup: language, interests, look and the daily brief, each
/// one screen, any of them skippable. A choice applies at once, so the screen
/// itself is the live preview. Skip puts back the choices the reader had when
/// it opened (the defaults on a first launch). Settings > Interests runs it again.
/// The permission prompt comes only from "Remind me", never on its own.
struct OnboardingFlow: View {
  @Bindable var store: ReaderPrefsStore
  /// Called once: `finished` from the last step, `skipped` from Skip.
  let close: (OnboardingState) -> Void

  @State private var step = OnboardingStep.language
  @State private var original: ReaderPrefs?
  @State private var model = SettingsModel()
  @State private var asking = false
  @State private var denied = false
  @State private var deck = TasteDeckLoader()
  @State private var testing = false
  @AppStorage(SettingsKey.notifyEnabled) private var notifyEnabled = false
  @AppStorage(SettingsKey.notifyDaily) private var notifyDaily = true
  @AppStorage(SettingsKey.notifyMinutes) private var notifyMinutes = NotifyPrefs.defaultMinutes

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
    .background(Palette.background.ignoresSafeArea())
    .environment(\.locale, lang.locale)
    .preferredColorScheme(prefs.appearance.colorScheme)
    .dynamicTypeSize(prefs.textSize.dynamicTypeRange)
    .onAppear { if original == nil { original = store.prefs } }
    // The tabs under the setup load the edition too; this joins the same read.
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
        go(OnboardingStep(rawValue: step.rawValue - 1))
      } label: {
        Image(systemName: "chevron.left")
          .font(.system(size: 18, weight: .semibold))
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .opacity(step == .language ? 0 : 1)
      .disabled(step == .language)
      .accessibilityLabel(t("Quay lại", "Back"))
      .accessibilityIdentifier("onboarding-back")
      Spacer()
      HStack(spacing: 6) {
        ForEach(OnboardingStep.allCases, id: \.self) { item in
          Capsule()
            .fill(item.rawValue <= step.rawValue ? Palette.foreground : Palette.border)
            .frame(width: 22, height: 4)
        }
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(t("Bước \(step.rawValue + 1) trên 4", "Step \(step.rawValue + 1) of 4"))
      Spacer()
      Button(t("Bỏ qua", "Skip")) { skip() }
        .font(.inter(16, .medium, relativeTo: .body))
        .foregroundStyle(Palette.mutedForeground)
        .frame(minWidth: 44, minHeight: 44)
        .accessibilityIdentifier("onboarding-skip")
    }
    .padding(.horizontal, Spacing.md)
  }

  @ViewBuilder private var bottomBar: some View {
    VStack(spacing: Spacing.xs) {
      if step == .brief {
        if notifyEnabled {
          primary(t("Xong", "Done"), id: "onboarding-done") { Task { await saveTime() } }
        } else if denied {
          primary(t("Bắt đầu đọc", "Start reading"), id: "onboarding-done") { close(.finished) }
        } else {
          primary(t("Nhắc tôi lúc \(timeText)", "Remind me at \(timeText)"), id: "onboarding-remind") {
            Task { await remind() }
          }
          .disabled(asking)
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
        "Bốn lựa chọn nhanh để AI;DR hợp với bạn. Bạn đổi lại được bất cứ lúc nào trong Cài đặt.",
        "Four quick choices make AI;DR yours. Change any of them later in Settings."))
      label(t("Ngôn ngữ", "Language"))
      ForEach([ReaderLanguage.en, .vi, .system], id: \.self) { option in
        choiceRow(
          LanguageSettingsScreen.name(option, in: lang),
          detail: option == .system
            ? "iPhone: " + (ReaderLanguage.system.resolve() == .vi ? "Tiếng Việt" : "English") : nil,
          selected: prefs.language == option, id: "onboarding-language-\(option.rawValue)"
        ) {
          store.prefs.language = option
        }
      }
      footnote(t(
        "Tin, ứng dụng và thông báo cùng đổi theo. Tiếng Việt và tiếng Anh không bao giờ thay thế cho nhau.",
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
        "Chọn bao nhiêu cũng được, hoặc không chọn. Tin về các chủ đề này được đưa lên cho bạn. Đổi lại lúc nào cũng được ở menu chủ đề trên Hôm nay hoặc trong Cài đặt.",
        "Pick any, or none. Stories on these topics move up for you. Change them any time from Today's topic menu or Settings."))
      if !deck.deck.isEmpty { tasteTestRow }
      label(t("Chọn nhanh theo công việc", "Start from your role"))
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
    }
  }

  /// Opens the taste test over the setup. Only with a deck: the row stays out until the edition is in.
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
          Text(t("Thử gu nhanh", "Take the taste test"))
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
    .accessibilityIdentifier("onboarding-taste-test")
  }

  /// Replaces the picks with the role's topics; the tiles below still toggle.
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
      title(t("Đọc sao cho dễ", "Make it easy to read"), id: "onboarding-look")
      preview
        .padding(.top, Spacing.xs)
      label(t("Giao diện", "Appearance"))
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: Spacing.sm), count: 4), spacing: Spacing.md) {
        ForEach(DisplaySettingsScreen.looks, id: \.value) { look in
          lookButton(look)
        }
      }
      label(t("Màu nhấn", "Accent"))
      HStack {
        ForEach(DisplaySettingsScreen.accents, id: \.value) { item in
          accentButton(item.value, name: t(item.vi, item.en), fill: item.fill, ink: item.ink)
        }
      }
      label(t("Cỡ chữ", "Text size"))
      textSize
    }
  }

  /// A story row in the look being chosen: every pick on this page redraws it.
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
      Text(t("Nhóm tác giả cho biết nó chạy được trên một GPU laptop.", "It runs on one laptop GPU, the authors say."))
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

  private func lookButton(_ look: DisplaySettingsScreen.Look) -> some View {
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

  /// "Match iPhone" on follows the system size; off hands the size to the slider.
  private var textSize: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Toggle(isOn: Binding(
        get: { prefs.textSize == .system },
        set: { store.prefs.textSize = $0 ? .system : .nearest(to: UIApplication.shared.preferredContentSizeCategory) }
      )) {
        Text(t("Theo iPhone", "Match iPhone"))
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
        "Mỗi ngày một thông báo, kèm tin nổi bật nhất. Không huy hiệu, không chuỗi ngày, không gì khác.",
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
        "Thông báo đang bật. Xong sẽ lưu giờ mới. Đổi hoặc tắt trong Cài đặt > Thông báo.",
        "Notifications are on. Done saves the new time. Change or turn them off in Settings > Notifications.")
    }
    if denied {
      return t(
        "Thông báo đang tắt cho AI;DR trong Cài đặt của iPhone. Bạn bật lại được sau trong Cài đặt > Thông báo.",
        "Notifications are off for AI;DR in iPhone Settings. You can turn them on later in Settings > Notifications.")
    }
    return t(
      "iPhone chỉ hỏi quyền khi bạn chạm Nhắc tôi. Đổi giờ hoặc tắt trong Cài đặt bất cứ lúc nào.",
      "iPhone asks for permission only if you tap Remind me. Change the time or turn it off in Settings any time.")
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

  /// Leaves with the choices the reader had when the setup opened.
  /// Puts back what the reader had, except the topics: a pick made on the
  /// topics step stays, as it does everywhere else the topics are chosen.
  private func skip() {
    if var original {
      original.interests = store.prefs.interests
      store.prefs = original
    }
    close(.skipped)
  }

  /// The one place the setup asks for permission: the reader tapped Remind me.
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

  /// Notifications were already on (a reader running the setup again): keep them, at the time on the wheel.
  private func saveTime() async {
    await model.reschedule(lang: lang)
    close(.finished)
  }
}
