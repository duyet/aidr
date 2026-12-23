import SwiftUI
import UIKit
import WidgetKit

/// What one widget draws. The widget fills it from the saved snapshot; the tests fill it by hand.
public struct WidgetCardContent: Sendable {
  public var timeline: TodayTimeline
  public var headlines: [WidgetHeadline]
  public var edition: WidgetEdition
  /// Which story the lead shows, from 0, and how many the arrow steps through.
  public var position: Int
  public var total: Int
  public var now: Date

  public init(
    timeline: TodayTimeline, headlines: [WidgetHeadline], edition: WidgetEdition, position: Int = 0,
    total: Int? = nil, now: Date = .now
  ) {
    self.timeline = timeline
    self.headlines = headlines
    self.edition = edition
    self.position = position
    self.total = total ?? headlines.count
    self.now = now
  }
}

public enum WidgetCardSize: String, CaseIterable, Sendable {
  case small, medium, large, extraLarge, circular, rectangular, inline
}

public enum WidgetCardLayout: String, CaseIterable, Sendable { case lead, brief, grid, stack }

public enum WidgetCardColor: String, CaseIterable, Sendable { case paper, yellow }

/// The drawing of every widget size. It holds no WidgetKit configuration, so a test can draw it to a picture.
/// `open` and `next` wrap a row and the arrow: only the widget extension can add a link or an intent.
///
/// The rule in every layout: a headline is whole before anything else gets room. Fewer stories, no picture
/// and no summary all come before a cut headline.
public struct WidgetCard: View {
  private let content: WidgetCardContent
  private let size: WidgetCardSize
  private let layout: WidgetCardLayout
  private let images: [String: UIImage]
  private let pictures: Bool
  private let accented: Bool
  private let look: WidgetLook
  private let open: (WidgetHeadline, AnyView) -> AnyView
  private let next: (AnyView) -> AnyView

  /// - Parameters:
  ///   - accented: clear or tinted icons. iOS drops the background and paints every view one colour by its
  ///     opacity, so the card draws larger text at full strength and no picture.
  ///   - hasBackground: false in StandBy, where yellow's dark ink would be lost on black.
  public init(
    _ content: WidgetCardContent, size: WidgetCardSize, layout: WidgetCardLayout = .brief,
    color: WidgetCardColor = .paper, images: [String: UIImage] = [:], pictures: Bool = true,
    accented: Bool = false, hasBackground: Bool = true,
    open: @escaping (WidgetHeadline, AnyView) -> AnyView = { $1 },
    next: @escaping (AnyView) -> AnyView = { $0 }
  ) {
    self.content = content
    self.size = size
    self.layout = layout
    self.images = accented ? [:] : images
    self.pictures = pictures && !accented
    self.accented = accented
    look = accented ? .accented : color == .yellow && hasBackground ? .yellow : .paper
    self.open = open
    self.next = next
  }

  public static func background(_ color: WidgetCardColor) -> Color {
    color == .yellow ? WidgetLook.yellow.background : WidgetLook.paper.background
  }

  private var lang: Lang { content.edition.lang }
  private var isSmall: Bool { size == .small }
  private var isLarge: Bool { size == .large || size == .extraLarge }

  public var body: some View {
    switch size {
    case .circular: circular
    case .rectangular: rectangular
    case .inline: inline
    default:
      GeometryReader { proxy in
        let area = CGSize(width: max(0, proxy.size.width - 32), height: max(0, proxy.size.height - 32))
        home(area)
          .frame(width: area.width, height: area.height, alignment: .topLeading)
          .padding(16)
      }
    }
  }

  @ViewBuilder private func home(_ area: CGSize) -> some View {
    if let first = content.headlines.first {
      switch (content.timeline, layout) {
      case (_, .lead): lead(first, area)
      case (_, .stack): stack(first, area)
      case (_, .grid) where pictures: grid(area)
      case (.models, _): models
      case (.papers, _): paper(first)
      default: brief(first, area)
      }
    } else {
      column {
        header()
        fitted(WidgetWords.open(lang), [16, 14.5, 13.5, 12.5])
        small(WidgetWords.empty(lang))
      }
    }
  }

  // MARK: Brief

  @ViewBuilder private func brief(_ first: WidgetHeadline, _ area: CGSize) -> some View {
    switch size {
    case .small:
      column {
        header()
        fitted(first.title, accented ? [18, 16, 14.5, 13.5, 12.5] : [16, 14.5, 13.5, 12.5], bold: accented)
        smallFoot
      }
    case .extraLarge:
      let left = (area.width - 24) * 0.52
      HStack(alignment: .top, spacing: 24) {
        column {
          header(trailing: false)
          leadBody(first, CGSize(width: left, height: area.height * 0.5))
          sourceLine(first)
        }
        .frame(width: left)
        column {
          HStack {
            Spacer(minLength: 0)
            freshness
          }
          numbered(Array(content.headlines.dropFirst()), from: 2, sizes: [14], sources: true)
        }
      }
    default:
      column {
        header()
        numbered(
          Array(content.headlines.prefix(accented ? (isLarge ? 5 : 2) : (isLarge ? 6 : 3))), from: 1,
          sizes: accented ? (isLarge ? [17, 15] : [16, 14.5]) : (isLarge ? [14] : [12.5]))
        if isLarge { countLine }
      }
    }
  }

  /// As many whole headlines as fit, then the same with the next size. The last try cuts, so something always shows.
  private func numbered(
    _ items: [WidgetHeadline], from start: Int, sizes: [CGFloat], sources: Bool = false
  ) -> some View {
    firstThatFits(
      Self.tries(items.count, sizes: sizes).map { attempt in
        AnyView(rows(Array(items.prefix(attempt.count)), from: start, size: attempt.size, lines: nil, sources: sources))
      },
      last: AnyView(rows(Array(items.prefix(2)), from: start, size: sizes.last ?? 12.5, lines: 2, sources: false))
    )
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  struct Attempt: Hashable {
    var count: Int
    var size: CGFloat
  }

  /// More stories first, then larger type.
  static func tries(_ count: Int, sizes: [CGFloat]) -> [Attempt] {
    guard count > 0 else { return [] }
    return stride(from: count, through: 1, by: -1).flatMap { count in
      sizes.map { Attempt(count: count, size: $0) }
    }
  }

  private func rows(
    _ items: [WidgetHeadline], from start: Int, size: CGFloat, lines: Int?, sources: Bool
  ) -> some View {
    let gap: CGFloat = isLarge ? 8 : 5
    return VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
        if index > 0 { rule.padding(.vertical, gap) }
        open(item, AnyView(row(item, number: start + index, size: size, lines: lines, source: sources)))
      }
    }
  }

  private func row(_ item: WidgetHeadline, number: Int, size: CGFloat, lines: Int?, source: Bool) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 8) {
      numeral(number, size: size)
      VStack(alignment: .leading, spacing: 2) {
        title(item.title, size, bold: accented).lineLimit(lines)
        if source, let source = item.source { small(source) }
      }
      Spacer(minLength: 0)
    }
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  @ViewBuilder private func numeral(_ number: Int, size: CGFloat) -> some View {
    if look.numberDisc {
      Text("\(number)")
        .font(.inter(10, .bold, relativeTo: .caption2))
        .foregroundStyle(look.background)
        .frame(width: 17, height: 17)
        .background(look.ink, in: Circle())
    } else {
      Text("\(number)")
        .font(.inter(size, .bold, relativeTo: .headline))
        .monospacedDigit()
        .foregroundStyle(look.accent)
        .frame(width: 14, alignment: .leading)
        .widgetAccentable()
    }
  }

  // MARK: Lead story

  @ViewBuilder private func lead(_ item: WidgetHeadline, _ area: CGSize) -> some View {
    let picture = image(item)
    switch size {
    case .small:
      if let picture {
        ViewThatFits(in: .vertical) {
          VStack(alignment: .leading, spacing: 7) {
            shaped(picture, in: CGSize(width: area.width, height: 72))
              .overlay(alignment: .bottomTrailing) { arrow.padding(5) }
            title(item.title, 13.5)
          }
          smallLead(item)
        }
      } else {
        smallLead(item)
      }
    case .medium:
      if let picture {
        let box = Self.fit(picture.size, in: CGSize(width: 118, height: area.height - 36))
        HStack(alignment: .top, spacing: 12) {
          column {
            header(short: true)
            fitted(item.title, [17, 15.5, 14, 13])
            sourceLine(item)
          }
          VStack(alignment: .trailing, spacing: 8) {
            shaped(picture, in: box)
            Spacer(minLength: 0)
            arrow
          }
        }
      } else {
        column {
          header()
          story(item, accented ? [21, 19, 17, 15] : [18, 16.5, 15, 13.5])
          foot(item)
        }
      }
    case .extraLarge:
      brief(item, area)
    default:
      column {
        header()
        leadBody(item, CGSize(width: area.width, height: area.height * 0.52))
        foot(item)
      }
    }
  }

  /// A long headline takes the place of the source line before it is cut.
  private func smallLead(_ item: WidgetHeadline) -> some View {
    let sizes: [CGFloat] = accented ? [18, 16, 14.5, 13.5, 12.5] : [16, 14.5, 13.5, 12.5]
    let whole = sizes.map { size in
      AnyView(
        VStack(alignment: .leading, spacing: 6) {
          title(item.title, size, bold: accented)
          Spacer(minLength: 0)
          foot(item)
        })
    }
    return column {
      header()
      firstThatFits(
        whole + [AnyView(title(item.title, 12.5, bold: accented))],
        last: AnyView(title(item.title, 12.5, bold: accented).lineLimit(6))
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  /// The picture in its own shape, then the story.
  private func leadBody(_ item: WidgetHeadline, _ box: CGSize) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      if let picture = image(item) { shaped(picture, in: box) }
      open(item, AnyView(story(item, accented ? [26, 23, 20, 17] : [21, 19, 17, 15])))
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// The headline, with its summary only when both are whole.
  private func story(_ item: WidgetHeadline, _ sizes: [CGFloat]) -> some View {
    let summaries = item.preview.map { preview in
      sizes.prefix(2).map { size in
        AnyView(
          VStack(alignment: .leading, spacing: 5) {
            title(item.title, size, bold: true)
            Text(preview)
              .font(.inter(13, .regular, relativeTo: .footnote))
              .foregroundStyle(look.mute)
              .multilineTextAlignment(.leading)
          })
      }
    }
    return firstThatFits(
      (summaries ?? []) + sizes.map { AnyView(title(item.title, $0, bold: true)) },
      last: AnyView(title(item.title, sizes.last ?? 13, bold: true).lineLimit(4))
    )
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func foot(_ item: WidgetHeadline) -> some View {
    HStack(spacing: 8) {
      // No source is better than half a source.
      ViewThatFits(in: .horizontal) {
        sourceLine(item)
        Color.clear.frame(width: 0, height: 0)
      }
      Spacer(minLength: 0)
      if isLarge, content.total > 1 { small("\(content.position + 1) / \(content.total)") }
      arrow
    }
  }

  // MARK: Stack

  @ViewBuilder private func stack(_ item: WidgetHeadline, _ area: CGSize) -> some View {
    if content.total > 1, let following = content.headlines.dropFirst().first {
      column {
        header()
        if isLarge {
          leadBody(item, CGSize(width: area.width, height: area.height * 0.48))
        } else if !isSmall, let picture = image(item) {
          HStack(alignment: .top, spacing: 12) {
            fitted(item.title, [16, 14.5, 13, 12])
            shaped(picture, in: CGSize(width: 96, height: 52))
          }
        } else {
          fitted(item.title, isSmall ? [14.5, 13, 12] : [18, 16.5, 15, 13.5], bold: accented)
        }
        nextCard(following)
      }
    } else {
      lead(item, area)
    }
  }

  private func nextCard(_ item: WidgetHeadline) -> some View {
    next(AnyView(
      HStack(spacing: 8) {
        title(item.title, isSmall ? 11 : 12).lineLimit(size == .medium ? 1 : 2)
        Spacer(minLength: 0)
        arrowDisc(isSmall ? 20 : 26, fill: look.card)
      }
      .padding(.leading, 10)
      .padding([.trailing, .vertical], isSmall ? 5 : 7)
      .background(look.soft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel("\(WidgetWords.next(lang)): \(item.title)")))
  }

  // MARK: Grid

  private func grid(_ area: CGSize) -> some View {
    let columns = isSmall ? 1 : size == .extraLarge ? 3 : 2
    let shown = Array(content.headlines.prefix(isSmall ? 1 : size == .medium ? 2 : columns * 2))
    let width = (area.width - CGFloat(columns - 1) * 12) / CGFloat(columns)
    let heights: [CGFloat] = isLarge ? [92, 80, 68, 56] : [68, 58, 48]
    return column {
      header()
      firstThatFits(
        heights.map { AnyView(gridRows(shown, columns, CGSize(width: width, height: $0), lines: nil)) },
        last: AnyView(
          gridRows(shown, columns, CGSize(width: width, height: heights.last ?? 48), lines: isLarge ? 3 : 2))
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
  }

  private func gridRows(_ items: [WidgetHeadline], _ columns: Int, _ box: CGSize, lines: Int?) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      ForEach(Array(stride(from: 0, to: items.count, by: columns)), id: \.self) { start in
        HStack(alignment: .top, spacing: 12) {
          ForEach(items[start..<min(start + columns, items.count)]) { item in
            open(item, AnyView(gridCell(item, box, lines: lines)))
          }
        }
      }
    }
  }

  private func gridCell(_ item: WidgetHeadline, _ box: CGSize, lines: Int?) -> some View {
    VStack(alignment: .leading, spacing: 5) {
      ZStack {
        look.soft
        if let picture = image(item) {
          let fitted = Self.fit(picture.size, in: box)
          Image(uiImage: picture).resizable().frame(width: fitted.width, height: fitted.height)
        } else {
          BrandGlyph().fill(look.mute.opacity(0.5)).frame(width: 18, height: 18)
        }
      }
      .frame(width: box.width, height: box.height)
      .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
      title(item.title, isLarge ? 12.5 : 12).lineLimit(lines)
    }
    .frame(width: box.width, alignment: .topLeading)
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  // MARK: Paper of the day

  private func paper(_ item: WidgetHeadline) -> some View {
    column {
      header()
      if isLarge, content.headlines.count > 1 {
        open(item, AnyView(story(item, accented ? [21, 19, 17, 15] : [19, 17, 15.5, 14])))
        earlierPapers
      } else {
        story(item, isSmall ? [15, 13.5, 12.5, 11.5] : accented ? [19, 17, 15] : [17, 15.5, 14, 13])
        sourceLine(item)
      }
    }
  }

  private var earlierPapers: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(content.headlines.dropFirst().prefix(4)) { item in
        rule.padding(.vertical, 7)
        open(item, AnyView(
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            small(item.date.flatMap { WidgetWords.dayAndMonth($0, lang: lang) } ?? "")
              .frame(width: 44, alignment: .leading)
            title(item.title, 13).lineLimit(1)
            Spacer(minLength: 0)
          }
          .contentShape(Rectangle())
          .accessibilityElement(children: .combine)))
      }
    }
  }

  // MARK: Models

  @ViewBuilder private var models: some View {
    if isSmall, let first = content.headlines.first {
      column {
        HStack(spacing: 7) {
          logo(first, 26)
          Spacer(minLength: 0)
          if let date = first.date.flatMap({ WidgetWords.dayAndMonth($0, lang: lang) }) { small(date) }
        }
        fitted(first.title, [17, 15.5, 14, 13], bold: true)
        if let score = first.score {
          VStack(alignment: .leading, spacing: 0) {
            Text("\(score)")
              .font(.inter(34, .bold, relativeTo: .largeTitle))
              .tracking(-1)
              .foregroundStyle(look.ink)
            small("Intelligence Index")
          }
          .accessibilityElement(children: .combine)
        } else {
          small(maker(first))
        }
      }
    } else {
      column {
        header()
        VStack(alignment: .leading, spacing: 0) {
          ForEach(Array(content.headlines.prefix(isLarge ? 6 : 3).enumerated()), id: \.element.id) { index, item in
            if index > 0 {
              if isLarge { rule.padding(.vertical, 7) } else { Color.clear.frame(height: 7) }
            }
            open(item, AnyView(modelRow(item)))
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }

  private func modelRow(_ item: WidgetHeadline) -> some View {
    HStack(spacing: 10) {
      logo(item, isLarge ? 30 : 27)
      VStack(alignment: .leading, spacing: 1) {
        title(item.title, isLarge ? 14 : 13, bold: accented).lineLimit(1)
        small(maker(item))
      }
      Spacer(minLength: 0)
      if let date = item.date.flatMap({ WidgetWords.dayAndMonth($0, lang: lang) }) { small(date) }
    }
    .contentShape(Rectangle())
    .accessibilityElement(children: .combine)
  }

  private func maker(_ item: WidgetHeadline) -> String {
    [item.source, item.kind].compactMap { $0 }.joined(separator: ", ")
  }

  @ViewBuilder private func logo(_ item: WidgetHeadline, _ side: CGFloat) -> some View {
    let shape = RoundedRectangle(cornerRadius: side * 0.24, style: .continuous)
    if accented {
      // A filled tile would come out as one white square.
      Text(ProviderMonogram(org: item.source ?? item.title).letters)
        .font(.system(size: side * 0.42, weight: .semibold, design: .rounded))
        .foregroundStyle(look.ink)
        .frame(width: side, height: side)
        .background(look.soft, in: shape)
    } else if let picture = images[WidgetPicturePlan.logoKey(item.id)] {
      Image(uiImage: picture).resizable().scaledToFit()
        .frame(width: side, height: side)
        .background(Color.white)
        .clipShape(shape)
    } else {
      let mark = ProviderMonogram(org: item.source ?? item.title)
      Text(mark.letters)
        .font(.system(size: side * 0.42, weight: .semibold, design: .rounded))
        .foregroundStyle(Palette.monogramInk)
        .frame(width: side, height: side)
        .background(Palette.monogram(mark.tone), in: shape)
    }
  }

  // MARK: Lock Screen

  /// The day's story count, or the mark when there is no count from today.
  private var circular: some View {
    ZStack {
      AccessoryWidgetBackground()
      if content.timeline == .news, let count = content.edition.count, count > 0, isFresh {
        VStack(spacing: -1) {
          Text("\(count)")
            .font(.system(size: 23, weight: .bold))
            .tracking(-0.5)
            .widgetAccentable()
          Text(WidgetWords.countNoun(count, lang: lang)).font(.system(size: 10, weight: .semibold))
        }
        .minimumScaleFactor(0.7)
        .lineLimit(1)
        .padding(4)
      } else {
        BrandGlyph().fill(.primary).frame(width: 34, height: 34).widgetAccentable()
      }
    }
    .accessibilityElement(children: .combine)
  }

  private var rectangular: some View {
    VStack(alignment: .leading, spacing: 2) {
      HStack(spacing: 4) {
        cutMark(12)
        Text(WidgetWords.title(content.timeline, lang: lang)).font(.system(size: 12, weight: .semibold)).lineLimit(1)
      }
      .widgetAccentable()
      let words = content.headlines.first?.title ?? WidgetWords.open(lang)
      firstThatFits(
        [15, 14, 13, 12].map { AnyView(Text(words).font(.system(size: $0, weight: .semibold))) },
        last: AnyView(Text(words).font(.system(size: 12, weight: .semibold)).lineLimit(3))
      )
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
    .accessibilityElement(children: .combine)
  }

  /// iOS draws this as one line of its own type, with room for one small template picture.
  private var inline: some View {
    Label {
      Text(content.headlines.first?.title ?? WidgetWords.title(content.timeline, lang: lang))
    } icon: {
      Image(uiImage: Self.inlineMark)
    }
  }

  private static let inlineMark: UIImage = {
    let size = CGSize(width: 16, height: 16)
    return UIGraphicsImageRenderer(size: size).image { context in
      UIBezierPath(roundedRect: CGRect(origin: .zero, size: size), cornerRadius: 3.5).fill()
      context.cgContext.setBlendMode(.clear)
      context.cgContext.addPath(BrandGlyph().path(in: CGRect(x: 0, y: 3, width: 16, height: 10)).cgPath)
      context.cgContext.fillPath()
    }
    .withRenderingMode(.alwaysTemplate)
  }()

  // MARK: Pieces

  private func column<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: isLarge ? 10 : 7) { content() }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private var isFresh: Bool {
    content.edition.updatedAt.map { WidgetWords.daysOld($0, now: content.now) <= 0 } ?? false
  }

  /// The mark, the name or the day, and how fresh the copy is. Short on small, and beside a picture.
  private func header(short: Bool = false, trailing: Bool = true) -> some View {
    let short = short || isSmall
    let date = content.edition.date
    let name = WidgetWords.title(content.timeline, lang: lang)
    let day = date.flatMap { TodayFormat.dayTitle($0, lang: lang) }
    return HStack(spacing: 6) {
      if accented { cutMark(16).widgetAccentable() } else { mark(16) }
      Text(short || content.timeline != .news ? name : day ?? name)
        .font(.inter(12, .semibold, relativeTo: .caption))
        .foregroundStyle(look.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.85)
      Spacer(minLength: 4)
      if short {
        if content.timeline != .papers, let day = date.flatMap({ WidgetWords.shortDay($0, lang: lang) }) { small(day) }
      } else if trailing, !content.headlines.isEmpty {
        freshness
      }
    }
    .frame(height: 16)
  }

  @ViewBuilder private var freshness: some View {
    if let updatedAt = content.edition.updatedAt {
      small(WidgetWords.freshness(updatedAt, now: content.now, lang: lang))
    }
  }

  /// "136 tin" and "Cập nhật 23:11" on one line. An old copy says only when it was saved.
  @ViewBuilder private var smallFoot: some View {
    let fresh = content.edition.updatedAt.map { WidgetWords.freshness($0, now: content.now, lang: lang) }
    if isFresh, let count = content.edition.count, let updatedAt = content.edition.updatedAt, let fresh {
      let stories = WidgetWords.count(count, lang: lang)
      ViewThatFits(in: .horizontal) {
        pair(stories, fresh)
        pair(stories, FreshnessLabel.clock(updatedAt, lang: lang))
      }
    } else if let fresh, let updatedAt = content.edition.updatedAt {
      ViewThatFits(in: .horizontal) {
        small(fresh)
        small(WidgetWords.saved(updatedAt, now: content.now, lang: lang))
      }
    }
  }

  private func pair(_ left: String, _ right: String) -> some View {
    HStack(spacing: 6) {
      small(left)
      Spacer(minLength: 0)
      small(right)
    }
  }

  @ViewBuilder private var countLine: some View {
    if let count = content.edition.count { small(WidgetWords.count(count, lang: lang, today: isFresh)) }
  }

  @ViewBuilder private func sourceLine(_ item: WidgetHeadline) -> some View {
    if let source = item.source { small(source) }
  }

  private func small(_ text: String) -> some View {
    Text(text)
      .font(.inter(11, accented ? .medium : .regular, relativeTo: .caption2))
      .foregroundStyle(look.mute)
      .lineLimit(1)
  }

  private var rule: some View { look.line.frame(height: 1) }

  /// The first choice that fits the height, or `last`. `ViewThatFits` traps when two of its children share
  /// a `ForEach` id, so each step has two fixed children and no ids.
  private func firstThatFits(_ choices: [AnyView], last: AnyView) -> AnyView {
    choices.reversed().reduce(last) { rest, choice in
      AnyView(
        ViewThatFits(in: .vertical) {
          choice
          rest
        })
    }
  }

  /// The largest size at which the headline is whole.
  private func fitted(_ text: String, _ sizes: [CGFloat], bold: Bool = true) -> some View {
    firstThatFits(
      sizes.map { AnyView(title(text, $0, bold: bold)) },
      last: AnyView(title(text, sizes.last ?? 12.5, bold: bold).lineLimit(5))
    )
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  private func title(_ text: String, _ size: CGFloat, bold: Bool = false) -> some View {
    Text(named(text))
      .font(.inter(size, bold ? .bold : .semibold, relativeTo: .headline))
      .tracking(size * -0.015)
      .foregroundStyle(look.ink)
      .multilineTextAlignment(.leading)
  }

  /// Company and model names in the accent colour, as in the app. Yellow and tinted keep one ink.
  private func named(_ text: String) -> AttributedString {
    guard look.colorsNames, content.timeline == .news else { return AttributedString(text) }
    var out = AttributedString()
    for segment in Highlight.keywords(text) {
      var piece = AttributedString(segment.text)
      if segment.kind == .entity { piece.swiftUI.foregroundColor = look.accent }
      out += piece
    }
    return out
  }

  private func mark(_ side: CGFloat) -> some View {
    BrandMark(size: side, tile: look.markTile, ink: look.markInk)
  }

  /// The mark with its glyph cut out. Clear and tinted icons paint a filled tile and its glyph the same colour.
  private func cutMark(_ side: CGFloat) -> some View {
    RoundedRectangle(cornerRadius: side * 0.2, style: .continuous)
      .fill(.primary)
      .overlay {
        BrandGlyph().frame(width: side, height: side * 0.6).blendMode(.destinationOut)
      }
      .compositingGroup()
      .frame(width: side, height: side)
      .accessibilityHidden(true)
  }

  private func image(_ item: WidgetHeadline) -> UIImage? { pictures ? images[item.id] : nil }

  /// The whole picture at its own shape. It is never cropped and nothing is written on it.
  private func shaped(_ picture: UIImage, in box: CGSize) -> some View {
    let fitted = Self.fit(picture.size, in: box)
    return Image(uiImage: picture)
      .resizable()
      .frame(width: fitted.width, height: fitted.height)
      .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
      .accessibilityHidden(true)
  }

  static func fit(_ size: CGSize, in box: CGSize) -> CGSize {
    guard size.width > 0, size.height > 0, box.width > 0, box.height > 0 else { return .zero }
    let scale = min(box.width / size.width, box.height / size.height)
    return CGSize(width: size.width * scale, height: size.height * scale)
  }

  @ViewBuilder private var arrow: some View {
    if content.total > 1 {
      next(AnyView(arrowDisc(28, fill: look.soft).accessibilityLabel(WidgetWords.next(lang))))
    }
  }

  private func arrowDisc(_ side: CGFloat, fill: Color) -> some View {
    Image(systemName: "chevron.right")
      .font(.system(size: side * 0.43, weight: .bold))
      .foregroundStyle(look.ink)
      .frame(width: side, height: side)
      .background(fill, in: Circle())
  }
}

/// The colours of one card.
struct WidgetLook {
  var background: Color
  var ink: Color
  var mute: Color
  var accent: Color
  var line: Color
  var soft: Color
  var card: Color
  var markTile: Color
  var markInk: Color
  var numberDisc = false
  var colorsNames = false

  static var paper: WidgetLook {
    WidgetLook(
      background: Palette.background, ink: Palette.foreground, mute: Palette.mutedForeground, accent: Palette.accent,
      line: Palette.border, soft: Palette.muted, card: Palette.background, markTile: Palette.signal,
      markInk: Palette.signalInk, colorsNames: true)
  }

  static var yellow: WidgetLook {
    let ink = Color(hex: "#1f1e1d")
    let yellow = Color(hex: "#f5c518")
    return WidgetLook(
      background: yellow, ink: ink, mute: Color(hex: "#4a3f10"), accent: ink, line: ink.opacity(0.2),
      soft: ink.opacity(0.1), card: yellow, markTile: ink, markInk: yellow, numberDisc: true)
  }

  /// iOS keeps only the opacity of these, so all text is at full strength.
  static var accented: WidgetLook {
    WidgetLook(
      background: .clear, ink: .primary, mute: .primary, accent: .primary, line: .primary.opacity(0.3),
      soft: .primary.opacity(0.18), card: .primary.opacity(0.18), markTile: .primary, markInk: .primary)
  }
}
