import AIDRKit
import SwiftUI

struct WeeksTab: View {
  let lang: Lang
  @State private var model: ArchiveWeeksModel
  @State private var retrying = false
  @State private var path: [Route] = []
  @State private var width: CGFloat = 0
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang) {
    self.lang = lang
    _model = State(initialValue: ArchiveWeeksModel())
  }

  private var columns: Int {
    FeedLayout.archiveColumns(width: width, phone: !DeviceName.isPad, accessibility: typeSize.isAccessibilitySize)
  }

  private func push(_ route: Route) {
    var transaction = Transaction()
    transaction.disablesAnimations = !Motion.enabled
    withTransaction(transaction) { path.append(route) }
  }

  var body: some View {
    NavigationStack(path: $path) {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          VStack(alignment: .leading, spacing: Spacing.sm) {
            Text(
              lang == .vi
                ? "Mỗi tuần, những tin AI đáng đọc nhất từ bản tin hằng ngày của AI;DR."
                : "Every week, the AI stories that mattered most, picked from the AI;DR daily editions."
            )
            .font(.inter(14, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            ArchiveFreshness(updatedAt: model.updatedAt, offline: model.refreshFailed && !model.editions.isEmpty, lang: lang)
          }
          .padding(.top, Spacing.md)
          .padding(.bottom, Spacing.lg)
          if (model.refreshFailed || retrying) && model.editions.isEmpty {
            LoadFailedView(lang: lang, isRetrying: retrying) {
              retrying = true
              await model.refresh()
              retrying = false
            }
            .padding(.vertical, Spacing.lg)
            .accessibilityIdentifier("archive-unavailable")
          } else if model.weeks.isEmpty {
            ArchiveNote(text: lang == .vi ? "Số đầu tiên sẽ ra sau khi tuần này kết thúc." : "The first issue comes out once this week closes.")
          } else {
            LazyVStack(spacing: Spacing.lg) {
              if let newest = model.weeks.first {
                WeekCard(week: newest, model: model, lang: lang, hero: true, wide: columns > 2)
              }
              ArchiveCardPairs(items: Array(model.weeks.dropFirst()), columns: columns) { week in
                WeekCard(week: week, model: model, lang: lang, hero: false)
              }
            }
          }
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xxl)
        .aidrReadingColumn(width: columns > 2 ? ReadingMeasure.cards : ReadingMeasure.column)
      }
      .onGeometryChange(for: CGFloat.self, of: { $0.size.width }, action: { width = $0 })
      .background(Palette.background)
      .statusBarBackdrop()
      .toolbar(.hidden, for: .navigationBar)
      .refreshable { await model.refresh() }
      .routeDestinations(lang: lang)
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .accessibilityIdentifier("weeks-list")
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await model.refresh() } }
    }
  }
}

private struct WeekCard: View {
  let week: String
  let model: ArchiveWeeksModel
  let lang: Lang
  let hero: Bool
  /// The picture beside the words, for a card as wide as an iPad.
  var wide = false

  private var isOpen: Bool { week == ArchiveCalendar.openWeek(today: model.today) }

  var body: some View {
    let edition = model.editions[week]
    let lead = edition?.lead(in: lang)
    let range = ArchiveCalendar.weekRange(week, lang: lang) ?? week
    NavigationLink(value: Route.week(id: week)) {
      card(edition: edition, lead: lead)
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isButton)
    .accessibilityLabel(
      [
        isOpen ? (lang == .vi ? "Đang diễn ra" : "In progress") : nil,
        ArchiveCalendar.issue(week).map { ArchiveCalendar.issueLabel($0, lang: lang) }, range, lead?.title(in: lang),
      ].compactMap { $0 }.joined(separator: ", ")
    )
    .accessibilityIdentifier("weeks-row-\(week)")
    .task { await model.ensure(week) }
  }

  private func card(edition: ArchiveWeekEdition?, lead: ArchiveWeekStory?) -> some View {
    let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
    return Group {
      if wide {
        HStack(alignment: .top, spacing: 0) {
          Color.clear
            .frame(maxWidth: .infinity, minHeight: 320, maxHeight: .infinity)
            .overlay { picture(lead) }
            .clipped()
            .overlay(alignment: .topLeading) { badge.padding(12) }
          words(edition: edition, lead: lead)
        }
        .fixedSize(horizontal: false, vertical: true)
      } else {
        VStack(alignment: .leading, spacing: 0) {
          Color.clear
            .aspectRatio(hero ? 16.0 / 10.0 : 4.0 / 3.0, contentMode: .fit)
            .overlay { picture(lead) }
            .clipped()
            .layoutPriority(1)
            .overlay(alignment: .topLeading) { badge.padding(hero ? 12 : 8) }
          words(edition: edition, lead: lead)
        }
      }
    }
    .background(Palette.card)
    .clipShape(shape)
    .overlay(shape.strokeBorder(Palette.border, lineWidth: 0.5))
    .contentShape(shape)
  }

  private func picture(_ lead: ArchiveWeekStory?) -> some View {
    ArchiveImageFill(
      url: lead?.imageUrl.flatMap(URL.init(string:)), category: lead?.category,
      maxPixel: hero ? 900 : 480, glyphSize: hero ? 30 : 22, whole: true)
  }

  private func words(edition: ArchiveWeekEdition?, lead: ArchiveWeekStory?) -> some View {
    VStack(alignment: .leading, spacing: hero ? 8 : 6) {
      Text(ArchiveWeekStrip.label(week, lang: lang) ?? week)
        .font(.inter(12, .medium, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      headline(edition: edition, lead: lead)
      if hero, let edition { more(edition) }
      Spacer(minLength: 0)
    }
    .padding(hero ? 16 : 10)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  @ViewBuilder
  private var badge: some View {
    if isOpen {
      HStack(spacing: 5) {
        Circle().fill(Palette.signal).frame(width: 6, height: 6)
        Text(lang == .vi ? "Đang diễn ra" : "In progress")
      }
      .modifier(BadgeStyle())
    } else if let issue = ArchiveCalendar.issue(week) {
      Text(ArchiveCalendar.issueLabel(issue, lang: lang))
        .modifier(BadgeStyle())
    }
  }

  @ViewBuilder
  private func headline(edition: ArchiveWeekEdition?, lead: ArchiveWeekStory?) -> some View {
    if let lead, let title = lead.title(in: lang) {
      ArchiveHeadline(text: title, size: hero ? 22 : 15, weight: .semibold)
        .lineLimit(hero ? 3 : 4)
        .multilineTextAlignment(.leading)
        .fixedSize(horizontal: false, vertical: true)
    } else if edition != nil {
      Text(lang == .vi ? "Chưa có bản tiếng Việt." : "No English edition yet.")
        .font(.inter(14, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
    } else {
      VStack(alignment: .leading, spacing: 6) {
        RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(Palette.muted).frame(height: 14)
        RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).fill(Palette.muted).frame(height: 14)
          .padding(.trailing, Spacing.xl)
      }
    }
  }

  @ViewBuilder
  private func more(_ edition: ArchiveWeekEdition) -> some View {
    let next = Array(edition.stories(in: lang).dropFirst().prefix(2))
    if !next.isEmpty {
      HStack(alignment: .top, spacing: 10) {
        ForEach(next) { story in
          VStack(alignment: .leading, spacing: 6) {
            Color.clear
              .aspectRatio(4.0 / 3.0, contentMode: .fit)
              .overlay {
                ArchiveImageFill(
                  url: story.imageUrl.flatMap(URL.init(string:)), category: story.category, maxPixel: 480,
                  glyphSize: 18, whole: true)
              }
              .clipShape(RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
            Text(story.title(in: lang) ?? "")
              .font(.inter(13, .medium, relativeTo: .footnote))
              .foregroundStyle(Palette.foreground)
              .lineLimit(3)
              .multilineTextAlignment(.leading)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        }
        if next.count == 1 { Color.clear.frame(maxWidth: .infinity, maxHeight: 1) }
      }
      .padding(.top, 6)
    }
  }
}

private struct BadgeStyle: ViewModifier {
  func body(content: Content) -> some View {
    content
      .font(.inter(11, .bold, relativeTo: .caption2))
      .foregroundStyle(Palette.foreground)
      .lineLimit(1)
      .padding(.horizontal, 8)
      .padding(.vertical, 4)
      .background(Palette.background.opacity(0.9), in: Capsule())
  }
}
