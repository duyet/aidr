import AIDRKit
import SwiftUI

/// One weekly edition from /api/week/:week, with in-place previous and next
/// issue so Back still returns to the list or the calendar.
struct WeekScreen: View {
  let week: String
  let lang: Lang
  @State private var model: ArchiveWeekModel
  @Environment(\.scenePhase) private var scenePhase
  @Environment(AppState.self) private var appState

  init(week: String, lang: Lang) {
    self.week = week
    self.lang = lang
    _model = State(initialValue: ArchiveWeekModel(week: week))
  }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        banner
        info
        ArchiveStepper(
          previousTitle: lang == .vi ? "Số trước" : "Previous",
          nextTitle: lang == .vi ? "Số sau" : "Next",
          canGoPrevious: model.canGoPrevious,
          canGoNext: model.canGoNext,
          previous: { model.step(-1) },
          next: { model.step(1) }
        )
        .padding(.top, Spacing.md)
        content
      }
      .padding(.horizontal, Spacing.lg)
      .padding(.bottom, Spacing.xxl)
    }
    .id(model.week)
    .background(Palette.background)
    .navigationTitle(ArchiveCalendar.weekTitle(model.week, lang: lang))
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        if let url = URL(string: "https://aidr.today/week/\(model.week)?lang=\(lang.rawValue)") {
          ShareLink(item: url).simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
        }
      }
    }
    .task(id: model.week) { await model.load() }
    .onChange(of: stories.map(\.itemId), initial: true) { _, ids in
      if !ids.isEmpty { appState.storyIDs = ids }
    }
    .refreshable { await model.load() }
    .accessibilityIdentifier("week-screen")
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await model.load() } }
    }
  }

  private var stories: [ArchiveWeekStory] { model.edition?.stories(in: lang) ?? [] }

  private var pictures: ArchiveCollage.Pictures? { model.edition.map { ArchiveCollage.pick($0, lang: lang) } }

  /// A collage of the week's top pictures under a scrim, with the issue and
  /// the title on it; the dates sit under it, on the page. Its height is
  /// fixed, so pictures arriving never move the page.
  private var banner: some View {
    let shape = RoundedRectangle(cornerRadius: 20, style: .continuous)
    return WeekCollage(stories: pictures?.cover ?? [])
      .frame(height: 248)
      .overlay {
        LinearGradient(
          stops: [
            .init(color: .black.opacity(0), location: 0.3),
            .init(color: .black.opacity(0.8), location: 1),
          ],
          startPoint: .top, endPoint: .bottom
        )
        .allowsHitTesting(false)
      }
      .overlay(alignment: .bottomLeading) {
        VStack(alignment: .leading, spacing: 8) {
          if let issue = model.issue {
            Text(ArchiveCalendar.issueLabel(issue, lang: lang))
              .font(.inter(12, .bold, relativeTo: .caption))
              .foregroundStyle(Palette.primaryForeground)
              .padding(.horizontal, 10)
              .padding(.vertical, 4)
              .background(Palette.accent, in: Capsule())
          }
          Text(lang == .vi ? "AI;DR Tuần Này" : "AI;DR Weekly")
            .font(.headline(30, .semibold, relativeTo: .title))
            .foregroundStyle(.white)
            .lineLimit(2)
            .minimumScaleFactor(0.7)
            .accessibilityAddTraits(.isHeader)
        }
        .padding(Spacing.lg)
      }
      .clipShape(shape)
      .overlay(shape.strokeBorder(Palette.border, lineWidth: 0.5))
      .padding(.top, Spacing.sm)
      .accessibilityElement(children: .combine)
      .accessibilityIdentifier("week-banner")
  }

  private var offline: Bool { model.refreshFailed && model.edition != nil }

  private var info: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(ArchiveCalendar.weekRange(model.week, lang: lang) ?? model.week)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      if model.edition?.isProvisional == true {
        HStack(spacing: 6) {
          Circle().fill(Palette.signal).frame(width: 6, height: 6)
          Text(lang == .vi ? "Đang diễn ra · xếp hạng tạm thời, số chính thức ra vào thứ Hai" : "In progress · provisional ranking, the issue lands on Monday")
        }
        .font(.inter(13, .medium, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
      } else if !stories.isEmpty {
        Text(
          lang == .vi
            ? "\(stories.count) tin AI đáng đọc nhất trong tuần"
            : "The \(stories.count) AI stories worth reading this week"
        )
        .font(.inter(14, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
      }
      if offline || model.edition?.isProvisional == true {
        ArchiveFreshness(updatedAt: model.updatedAt, offline: offline, lang: lang)
      }
    }
    .padding(.top, Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("week-header")
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading where model.edition == nil:
      ProgressView().frame(maxWidth: .infinity).padding(Spacing.xxl)
    case .missing:
      ArchiveNote(text: lang == .vi ? "Chưa có số báo cho tuần này." : "There is no edition for this week yet.", systemImage: "calendar")
    case .failed:
      ArchiveNote(text: lang == .vi ? "Không tải được. Kiểm tra kết nối rồi kéo để thử lại." : "Couldn't load. Check your connection and pull to retry.", systemImage: "wifi.slash")
    default:
      if let edition = model.edition {
        if let intro = edition.intro(in: lang) {
          Text(intro)
            .font(.inter(16, relativeTo: .body))
            .lineSpacing(4)
            .foregroundStyle(Palette.body)
            .padding(.top, Spacing.lg)
        }
        if stories.isEmpty {
          ArchiveNote(text: lang == .vi ? "Chưa có bản tiếng Việt cho tuần này." : "No English edition for this week yet.")
        } else {
          let hidden = pictures?.hiddenCards ?? []
          VStack(alignment: .leading, spacing: Spacing.lg) {
            // The cover story whole, the next two as features, the rest two to a row.
            ForEach(stories.prefix(3)) { story in
              WeekStoryCard(
                story: story, style: .hero, blurbLines: story.rank == 1 ? nil : 3,
                showsPicture: !hidden.contains(story.itemId), lang: lang)
            }
            ArchiveCardPairs(items: Array(stories.dropFirst(3))) { story in
              WeekStoryCard(story: story, style: .tile, showsPicture: !hidden.contains(story.itemId), lang: lang)
            }
          }
          .padding(.top, Spacing.lg)
        }
      }
    }
  }
}

/// The banner's pictures: the first large on the left, up to four
/// more beside it. With no pictures yet, the topic placeholder fills it.
private struct WeekCollage: View {
  let stories: [ArchiveWeekStory]
  private let gap: CGFloat = 3

  var body: some View {
    GeometryReader { geo in
      let rest = Array(stories.dropFirst().prefix(4))
      let main = rest.isEmpty ? geo.size.width : (geo.size.width - gap) * 0.6
      HStack(spacing: gap) {
        tile(stories.first, glyph: 34, maxPixel: 900, whole: true)
          .frame(width: main)
        if !rest.isEmpty {
          side(rest)
        }
      }
    }
    .background(Palette.muted)
  }

  @ViewBuilder
  private func side(_ rest: [ArchiveWeekStory]) -> some View {
    VStack(spacing: gap) {
      switch rest.count {
      case 1:
        tile(rest[0])
      case 2:
        tile(rest[0])
        tile(rest[1])
      case 3:
        tile(rest[0])
        HStack(spacing: gap) {
          tile(rest[1])
          tile(rest[2])
        }
      default:
        HStack(spacing: gap) {
          tile(rest[0])
          tile(rest[1])
        }
        HStack(spacing: gap) {
          tile(rest[2])
          tile(rest[3])
        }
      }
    }
  }

  private func tile(_ story: ArchiveWeekStory?, glyph: CGFloat = 18, maxPixel: Int = 420, whole: Bool = false)
    -> some View
  {
    ArchiveImageFill(
      url: story?.imageUrl.flatMap(URL.init(string:)), category: story?.category, maxPixel: maxPixel,
      glyphSize: glyph, whole: whole
    )
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

/// One weekly story as a card that opens the story.
private struct WeekStoryCard: View {
  let story: ArchiveWeekStory
  let style: ArchiveStoryCard.Style
  var blurbLines: Int? = 3
  /// False when the page already shows this picture: the topic glyph stands in.
  var showsPicture = true
  let lang: Lang
  @Environment(\.storyOpener) private var opener

  var body: some View {
    NavigationLink(value: Route.story(id: story.itemId)) {
      ArchiveStoryCard(
        title: story.title(in: lang) ?? "", category: story.category,
        meta: ArchiveCardMeta.line(rank: story.rank, host: story.source),
        imageURL: showsPicture ? story.imageUrl.flatMap(URL.init(string:)) : nil,
        blurb: story.blurb(in: lang), blurbLines: blurbLines, style: style, lang: lang)
    }
    .buttonStyle(.plain)
    .storyPeek(
      id: story.itemId, lang: lang, title: story.title(in: lang) ?? "",
      imageURL: story.imageUrl.flatMap(URL.init(string:)),
      open: opener.map { opener in { opener.open(.story(id: story.itemId)) } })
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(.isButton)
    .accessibilityLabel(
      [story.title(in: lang), story.category.map { Topic.label($0, lang: lang) }, story.source].compactMap { $0 }.joined(separator: ", ")
    )
    .accessibilityIdentifier("week-story-\(story.rank)")
  }
}
