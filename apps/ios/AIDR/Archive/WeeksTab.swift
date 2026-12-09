import AIDRKit
import SwiftUI

/// The weekly editions, newest first. The week still in progress leads.
struct WeeksTab: View {
  let lang: Lang
  @State private var model: ArchiveWeeksModel
  /// A Try again is running: the failed view stays up with its spinner,
  /// since the model clears its failure when the refresh starts.
  @State private var retrying = false
  @State private var path: [Route] = []
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang) {
    self.lang = lang
    _model = State(initialValue: ArchiveWeeksModel())
  }

  /// With motion off (E-ink, Reduce Motion) the page appears without sliding.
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
            Text(lang == .vi ? "AI;DR Tuần này" : "AI;DR Weekly")
              .font(.headline(28, .semibold, relativeTo: .title))
              .tracking(-0.6)
              .foregroundStyle(Palette.foreground)
              .accessibilityAddTraits(.isHeader)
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
                WeekCard(week: newest, model: model, lang: lang, hero: true)
              }
              ArchiveCardPairs(items: Array(model.weeks.dropFirst())) { week in
                WeekCard(week: week, model: model, lang: lang, hero: false)
              }
            }
          }
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xxl)
      }
      .background(Palette.background)
      .statusBarBackdrop()
      .toolbar(.hidden, for: .navigationBar)
      .refreshable { await model.refresh() }
      .routeDestinations(lang: lang)
    }
    // For the story preview's Open: links push by themselves, a menu button cannot.
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .accessibilityIdentifier("weeks-list")
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await model.refresh() } }
    }
  }
}

/// One weekly edition as a card: the lead story's picture with the issue on
/// it, the week, and the lead headline. The newest week is the hero: a larger
/// picture and headline, and the next two stories under it.
private struct WeekCard: View {
  let week: String
  let model: ArchiveWeeksModel
  let lang: Lang
  let hero: Bool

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
    let shape = RoundedRectangle(cornerRadius: hero ? 20 : 16, style: .continuous)
    return VStack(alignment: .leading, spacing: 0) {
      Color.clear
        .aspectRatio(hero ? 16.0 / 10.0 : 4.0 / 3.0, contentMode: .fit)
        .overlay {
          // Whole on every card: a picture with text baked in is never cut.
          ArchiveImageFill(
            url: lead?.imageUrl.flatMap(URL.init(string:)), category: lead?.category,
            maxPixel: hero ? 900 : 480, glyphSize: hero ? 30 : 22, whole: true)
        }
        .clipped()
        .layoutPriority(1)
        .overlay(alignment: .topLeading) { badge.padding(hero ? 12 : 8) }
      VStack(alignment: .leading, spacing: hero ? 8 : 6) {
        Text(ArchiveWeekStrip.label(week, lang: lang) ?? week)
          .font(.mono(11, weight: .medium))
          .tracking(0.6)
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
    .background(Palette.card)
    .clipShape(shape)
    .overlay(shape.strokeBorder(Palette.border, lineWidth: 0.5))
    .contentShape(shape)
  }

  @ViewBuilder
  private var badge: some View {
    if isOpen {
      HStack(spacing: 5) {
        Circle().fill(Palette.signal).frame(width: 6, height: 6)
        Text((lang == .vi ? "Đang diễn ra" : "In progress").uppercased())
      }
      .modifier(BadgeStyle())
    } else if let issue = ArchiveCalendar.issue(week) {
      Text(ArchiveCalendar.issueLabel(issue, lang: lang).uppercased())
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
        RoundedRectangle(cornerRadius: 4, style: .continuous).fill(Palette.muted).frame(height: 14)
        RoundedRectangle(cornerRadius: 4, style: .continuous).fill(Palette.muted).frame(height: 14)
          .padding(.trailing, Spacing.xl)
      }
    }
  }

  /// The hero's second and third stories, two small pictures with their headlines.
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
              .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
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

/// The issue or "in progress" label sitting on a card's picture.
private struct BadgeStyle: ViewModifier {
  func body(content: Content) -> some View {
    content
      .font(.mono(10, weight: .bold))
      .tracking(0.8)
      .foregroundStyle(Palette.foreground)
      .lineLimit(1)
      .padding(.horizontal, 8)
      .padding(.vertical, 4)
      .background(Palette.background.opacity(0.9), in: Capsule())
  }
}
