import AIDRKit
import SwiftUI

/// The taste test (plans/personalization-2026-12.md, section 4): a stack of the
/// deck's stories, one in front and two peeking behind. The reader likes, hides
/// or skips each, by the buttons or by a drag, then reads what the test made of
/// them, edits it and saves. `stories` is the deck from `Taste.deck`. `onDone`
/// gets the profile after the answers and the topics the reader follows now;
/// the caller keeps both. `onClose` leaves with nothing saved.
struct TasteTestView: View {
  let stories: [Item]
  let lang: Lang
  let onDone: (TasteProfile, Set<ReaderInterest>) -> Void
  let onClose: () -> Void

  @State private var cards: [TasteCard] = []
  @State private var drag = CardDrag()
  /// A card is on its way out; another answer waits for it.
  @State private var settling = false
  @State private var ticks = 0
  @State private var chosen = ReaderPrefsStore.shared.prefs.interests
  @State private var kept = TasteRead(more: [], less: [])
  @State private var adding = false

  /// How far a drag must go to count as an answer.
  private static let threshold: CGFloat = 110
  /// How far each card behind shows below the one in front.
  private static let peek: CGFloat = 16

  private struct CardDrag {
    var id = ""
    var x: CGFloat = 0
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
  private var finished: Bool { cards.count >= stories.count }
  /// The card's moves: a spring, or only a fade with Reduce Motion.
  private var settle: Animation { Motion.spring ?? .easeInOut(duration: 0.2) }

  var body: some View {
    VStack(spacing: 0) {
      topBar
      if finished {
        result.transition(.opacity)
      } else {
        test.transition(.opacity)
      }
    }
    .font(.inter(16, relativeTo: .body))
    .foregroundStyle(Palette.foreground)
    .tint(Palette.accent)
    .background(Palette.background.ignoresSafeArea())
    .environment(\.locale, lang.locale)
    .preferredColorScheme(ReaderStyle.current.appearance.colorScheme)
    .dynamicTypeSize(ReaderStyle.current.textSize.dynamicTypeRange)
    .sensoryFeedback(.impact(weight: .light), trigger: ticks)
  }

  // MARK: Chrome

  private var topBar: some View {
    HStack {
      Button(action: onClose) {
        Image(systemName: "xmark")
          .font(.system(size: 17, weight: .semibold))
          .frame(width: 44, height: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(t("Đóng", "Close"))
      .accessibilityIdentifier("taste-close")
      Spacer()
      if !finished {
        let place = min(cards.count + 1, stories.count)
        Text(t("\(place) trên \(stories.count)", "\(place) of \(stories.count)"))
          .font(.inter(14, .semibold, relativeTo: .subheadline))
          .monospacedDigit()
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("taste-progress")
      }
      Spacer()
      Color.clear.frame(width: 44, height: 44)
    }
    .padding(.horizontal, Spacing.md)
  }

  private func heading(_ text: String, id: String) -> some View {
    Text(text)
      .font(.headline(28, .semibold, relativeTo: .title))
      .tracking(-0.4)
      .fixedSize(horizontal: false, vertical: true)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier(id)
  }

  // MARK: The cards

  private var test: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        heading(t("Thử gu nhanh", "Quick taste test"), id: "taste-title")
        Text(TasteCopy.lead(count: stories.count, lang: lang))
          .font(.inter(15, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
          .lineLimit(3)
      }
      deckStack
      answerBar
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, Spacing.sm)
    .padding(.bottom, Spacing.md)
  }

  /// The front card and the two behind it, drawn back to front.
  private var deckStack: some View {
    let upcoming = Array(stories.dropFirst(cards.count).prefix(3))
    return ZStack {
      ForEach(Array(upcoming.enumerated()).reversed(), id: \.element.id) { entry in
        card(entry.element, depth: entry.offset)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .padding(.bottom, Self.peek * 2)
  }

  private func card(_ item: Item, depth: Int) -> some View {
    let front = depth == 0
    let x = drag.id == item.id ? drag.x : 0
    return ZStack {
      RoundedRectangle(cornerRadius: Radius.card, style: .continuous).fill(Palette.card)
      RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.border, lineWidth: 1)
      if front { content(item) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .overlay(alignment: .topLeading) { stamp("heart.fill", ink: StoryLikeButton.red, strength: x) }
    .overlay(alignment: .topTrailing) { stamp("xmark", ink: Palette.foreground, strength: -x) }
    .scaleEffect(1 - CGFloat(depth) * 0.04)
    .offset(x: front ? x : 0, y: CGFloat(depth) * Self.peek)
    .rotationEffect(.degrees(front && Motion.enabled ? Double(x) / 22 : 0), anchor: .bottom)
    .transition(.opacity)
    .allowsHitTesting(front)
    .simultaneousGesture(dragGesture(item, front: front))
    .accessibilityElement(children: .combine)
    .accessibilityHidden(!front)
    .accessibilityIdentifier(front ? "taste-card" : "taste-card-behind")
    .accessibilityAction(named: Text(t("Thích", "Like"))) { if front { send(.like, item) } }
    .accessibilityAction(named: Text(t("Ẩn", "Hide"))) { if front { send(.hide, item) } }
    .accessibilityAction(named: Text(t("Bỏ qua", "Skip"))) { if front { send(.skip, item) } }
  }

  /// The topic chip, the headline, the short summary and the publisher's host,
  /// in the reader's language only. It scrolls when the text is long.
  private func content(_ item: Item) -> some View {
    let topic = ReaderInterest.allCases.first { $0.matches(item) }
    let summary = lang == .vi ? item.summaryVi : item.summary
    return ScrollView {
      VStack(alignment: .leading, spacing: Spacing.md) {
        if let topic {
          HStack(spacing: 6) {
            Image(systemName: topic.symbol)
              .font(.system(size: 13, weight: .semibold))
              .foregroundStyle(Palette.topic(topic.color))
            Text(topic.title(lang))
              .font(.inter(13, .semibold, relativeTo: .footnote))
          }
          .padding(.horizontal, Spacing.md)
          .frame(minHeight: 32)
          .background(Palette.muted, in: Capsule())
        }
        Text(item.title(in: lang) ?? "")
          .font(.headline(24, .semibold, relativeTo: .title2))
          .fixedSize(horizontal: false, vertical: true)
        if let summary, !summary.isEmpty {
          Text(summary)
            .font(.inter(16, relativeTo: .body))
            .foregroundStyle(Palette.body)
            .fixedSize(horizontal: false, vertical: true)
        }
        if let host = TodayFormat.host(item.url) {
          Text(host)
            .font(.inter(13, .medium, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
        }
      }
      .padding(Spacing.xl)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .scrollBounceBehavior(.basedOnSize)
  }

  /// What the drag is about to do, fading in as the card nears the threshold.
  private func stamp(_ symbol: String, ink: Color, strength: CGFloat) -> some View {
    Image(systemName: symbol)
      .font(.system(size: 20, weight: .bold))
      .foregroundStyle(ink)
      .frame(width: 44, height: 44)
      .background(Palette.background, in: Circle())
      .padding(Spacing.md)
      .opacity(Double(max(0, min(1, strength / Self.threshold))))
      .accessibilityHidden(true)
  }

  private var answerBar: some View {
    HStack(alignment: .center) {
      roundButton("xmark", title: t("Ẩn", "Hide"), ink: Palette.foreground, id: "taste-hide") { send(.hide) }
      Spacer()
      Button { send(.skip) } label: {
        Text(t("Bỏ qua", "Skip"))
          .font(.inter(16, .medium, relativeTo: .body))
          .foregroundStyle(Palette.mutedForeground)
          .frame(minWidth: 72, minHeight: 44)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityIdentifier("taste-skip")
      Spacer()
      roundButton("heart.fill", title: t("Thích", "Like"), ink: StoryLikeButton.red, id: "taste-like") { send(.like) }
    }
    .padding(.horizontal, Spacing.lg)
  }

  private func roundButton(
    _ symbol: String, title: String, ink: Color, id: String, action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      VStack(spacing: 6) {
        Image(systemName: symbol)
          .font(.system(size: 22, weight: .semibold))
          .foregroundStyle(ink)
          .frame(width: 64, height: 64)
          .background(Palette.card, in: Circle())
          .overlay { Circle().strokeBorder(Palette.border, lineWidth: 1) }
        Text(title)
          .font(.inter(13, .medium, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
      }
      .frame(minWidth: 72, minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(title)
    .accessibilityIdentifier(id)
  }

  // MARK: Answers

  private func dragGesture(_ item: Item, front: Bool) -> some Gesture {
    DragGesture(minimumDistance: 14)
      .onChanged { value in
        guard front, !settling else { return }
        let across = abs(value.translation.width) > abs(value.translation.height)
        // A vertical drag scrolls a long card; once the card follows a drag it keeps following.
        guard across || drag.id == item.id else { return }
        drag = CardDrag(id: item.id, x: value.translation.width)
      }
      .onEnded { value in
        guard front, !settling, drag.id == item.id else { return }
        let width = value.translation.width
        if width > Self.threshold {
          send(.like, item)
        } else if width < -Self.threshold {
          send(.hide, item)
        } else {
          withAnimation(Motion.spring) { drag = CardDrag(id: item.id, x: 0) }
        }
      }
  }

  /// An answer from a button: it goes to the card in front.
  private func send(_ answer: TasteAnswer) {
    guard let item = stories.dropFirst(cards.count).first else { return }
    send(answer, item)
  }

  /// Like and Hide carry the card off the way it was dragged, when motion is
  /// on; with Reduce Motion, and for Skip, the card fades.
  private func send(_ answer: TasteAnswer, _ item: Item) {
    guard !settling, stories.dropFirst(cards.count).first?.id == item.id else { return }
    settling = true
    if answer != .skip { ticks += 1 }
    guard Motion.enabled, answer != .skip else {
      commit(answer, item)
      return
    }
    let exit: CGFloat = answer == .like ? 700 : -700
    withAnimation(.easeIn(duration: 0.2)) {
      drag = CardDrag(id: item.id, x: exit)
    } completion: {
      commit(answer, item)
    }
  }

  private func commit(_ answer: TasteAnswer, _ item: Item) {
    withAnimation(settle) { cards.append(TasteCard(item: item, answer: answer)) }
    settling = false
    if cards.count >= stories.count { kept = Taste.read(cards) }
  }

  // MARK: What it learned

  @ViewBuilder private var result: some View {
    let asked = Taste.read(cards)
    let nothing = asked.more.isEmpty && asked.less.isEmpty
    VStack(spacing: 0) {
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.md) {
          heading(t("Mình đoán gu của bạn thế này", "Here's my read on you"), id: "taste-result")
          if nothing {
            Text(t("Mình chưa đoán được gu của bạn.", "I couldn't read you yet."))
              .font(.inter(16, relativeTo: .body))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityIdentifier("taste-unread")
          } else {
            if let sentence = TasteCopy.sentence(kept, lang: lang) {
              Text(sentence)
                .font(.inter(17, relativeTo: .body))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("taste-sentence")
            }
            if !kept.more.isEmpty {
              chipRow(t("Xem nhiều hơn", "More of"), topics: kept.more, id: "taste-more-") { topic in
                kept.more.removeAll { $0 == topic }
              }
            }
            if !kept.less.isEmpty {
              chipRow(t("Xem ít đi", "Less of"), topics: kept.less, id: "taste-less-") { topic in
                kept.less.removeAll { $0 == topic }
              }
            }
          }
          if nothing || adding {
            tiles
          } else {
            Button {
              withAnimation(Motion.spring) { adding = true }
            } label: {
              Label(t("Thêm chủ đề", "Add topics"), systemImage: "plus.circle")
                .font(.inter(15, .medium, relativeTo: .subheadline))
                .foregroundStyle(Palette.accent)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("taste-add-topics")
          }
        }
        .padding(.horizontal, Spacing.xl)
        .padding(.top, Spacing.md)
        .padding(.bottom, Spacing.xl)
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .scrollBounceBehavior(.basedOnSize)
      VStack(spacing: Spacing.xs) {
        Button { save() } label: {
          Text(nothing ? t("Xong", "Done") : t("Đúng rồi", "Looks right"))
            .font(.inter(17, .semibold, relativeTo: .body))
            .foregroundStyle(Palette.primaryForeground)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(Palette.primary, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("taste-save")
        Button { restart() } label: {
          Text(t("Làm lại", "Start over"))
            .font(.inter(16, .medium, relativeTo: .body))
            .foregroundStyle(Palette.foreground)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("taste-restart")
      }
      .padding(.horizontal, Spacing.xl)
      .padding(.top, Spacing.sm)
      .padding(.bottom, Spacing.md)
    }
  }

  /// A row of topics the reader can take out of the read, one tap each.
  private func chipRow(
    _ title: String, topics: [ReaderInterest], id: String, remove: @escaping (ReaderInterest) -> Void
  ) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.sm) {
        ForEach(topics) { topic in
          Button {
            withAnimation(Motion.quick) { remove(topic) }
          } label: {
            HStack(spacing: 6) {
              Image(systemName: topic.symbol)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Palette.topic(topic.color))
              Text(topic.title(lang))
                .font(.inter(14, .medium, relativeTo: .subheadline))
              Image(systemName: "xmark")
                .font(.system(size: 10, weight: .bold))
                .foregroundStyle(Palette.mutedForeground)
            }
            .padding(.horizontal, Spacing.lg)
            .frame(minHeight: 44)
            .background(Palette.card, in: Capsule())
            .overlay { Capsule().strokeBorder(Palette.border, lineWidth: 1) }
            .contentShape(Capsule())
          }
          .buttonStyle(.plain)
          .accessibilityLabel(t("Bỏ \(topic.title(lang))", "Remove \(topic.title(lang))"))
          .accessibilityIdentifier(id + topic.rawValue)
        }
      }
    }
  }

  /// The interest tiles the setup and Settings already have. A tile follows the
  /// topic; a topic in the read shows as picked, and a tap takes it out.
  private var tiles: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(t("Thêm chủ đề", "Add topics"))
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
      LazyVGrid(
        columns: [GridItem(.flexible(), spacing: Spacing.sm), GridItem(.flexible(), spacing: Spacing.sm)],
        spacing: Spacing.sm
      ) {
        ForEach(ReaderInterest.allCases) { interest in
          InterestTile(
            interest: interest, selected: chosen.contains(interest) || kept.more.contains(interest), lang: lang,
            identifier: "taste-interest-\(interest.rawValue)"
          ) {
            toggle(interest)
          }
        }
      }
    }
  }

  private func toggle(_ interest: ReaderInterest) {
    if chosen.contains(interest) || kept.more.contains(interest) {
      chosen.remove(interest)
      kept.more.removeAll { $0 == interest }
    } else {
      chosen.insert(interest)
      kept.less.removeAll { $0 == interest }
    }
  }

  private func save() {
    let out = Taste.applyInterview(
      LearnedTaste.shared.profile, interests: chosen, cards: cards, kept: kept, day: Taste.day(Date()))
    onDone(out.profile, Set(out.interests))
  }

  private func restart() {
    withAnimation(settle) {
      cards = []
      kept = TasteRead(more: [], less: [])
      adding = false
      drag = CardDrag()
      chosen = ReaderPrefsStore.shared.prefs.interests
    }
  }
}
