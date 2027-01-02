import AIDRKit
import SwiftUI

struct CalendarTab: View {
  let lang: Lang
  @State private var model: ArchiveMonthModel
  @State private var preview: ArchiveDayPreview
  @State private var weeks: ArchiveWeeksModel
  @State private var selectedDate: String?
  @State private var path: [Route] = []
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang) {
    self.lang = lang
    _model = State(initialValue: ArchiveMonthModel(lang: lang))
    _preview = State(initialValue: ArchiveDayPreview())
    _weeks = State(initialValue: ArchiveWeeksModel())
  }

  private var selectedWeek: String? { selectedDate.flatMap { ArchiveCalendar.isoWeek(ofDate: $0) } }

  private func push(_ route: Route) {
    var transaction = Transaction()
    transaction.disablesAnimations = !Motion.enabled
    withTransaction(transaction) { path.append(route) }
  }

  var body: some View {
    NavigationStack(path: $path) {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          MonthHeader(model: model, lang: lang)
          freshness
            .padding(.top, Spacing.xs)
          MonthGrid(model: model, lang: lang, selected: $selectedDate)
            .padding(.top, Spacing.lg)
          MonthLegend(lang: lang)
            .padding(.top, Spacing.sm)
          MonthAgenda(model: model, preview: preview, lang: lang, selected: selectedDate)
            .padding(.top, Spacing.lg)
          WeekEditionSection(week: selectedWeek, weeks: weeks, lang: lang)
            .padding(.top, Spacing.xl)
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xxl)
        .aidrReadingColumn()
      }
      .background(Palette.background)
      .statusBarBackdrop()
      .toolbar(.hidden, for: .navigationBar)
      .refreshable { await model.load(lang: lang, force: true) }
      .routeDestinations(lang: lang)
    }
    .environment(\.storyOpener, StoryOpener { route in push(route) })
    .task(id: ArchiveLoadKey(page: model.month, lang: lang)) { await model.load(lang: lang) }
    .task(id: ArchiveLoadKey(page: selectedDate ?? "", lang: lang)) {
      guard let date = selectedDate else { return }
      await preview.load(date: date, lang: lang)
    }
    .task(id: selectedWeek ?? "") {
      guard let week = selectedWeek, ArchiveCalendar.issue(week) != nil else { return }
      await weeks.ensure(week)
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await model.load(lang: lang) } }
    }
    .onChange(of: model.agenda.map(\.date), initial: true) { _, dates in
      if let selectedDate, model.monthDates.contains(selectedDate) { return }
      if let first = dates.first { selectedDate = first }
    }
  }

  private var freshness: some View {
    ArchiveFreshness(updatedAt: model.updatedAt, offline: model.isOffline, lang: lang, detail: model.lastError)
  }
}

/// The face is 40 pt and the row pitch 44 pt: the 2 pt above and below each face are still its hit area.
private let cellHeight: CGFloat = 40
private let cellInset: CGFloat = 2
private let cellRadius: CGFloat = Radius.picture
/// Seven columns leave about 49 pt a day on a phone. At accessibility sizes the number is as large as that width
/// allows, and the face is tall enough for it.
private let largeCellHeight: CGFloat = 56

private struct MonthHeader: View {
  let model: ArchiveMonthModel
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          title
          HStack(spacing: Spacing.sm) { controls }
            // The spinner comes and goes before the buttons, so they hold the trailing edge and never move under a finger.
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
      } else {
        HStack(spacing: Spacing.sm) {
          title
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Spacer(minLength: Spacing.sm)
          controls
        }
      }
    }
    .tint(Palette.foreground)
    .padding(.top, Spacing.md)
  }

  private var title: some View {
    Text(ArchiveCalendar.monthTitle(model.month, lang: lang))
      .font(.headline(26, .semibold, relativeTo: .title))
      .foregroundStyle(Palette.foreground)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier("calendar-month")
  }

  @ViewBuilder private var controls: some View {
    if model.isLoading { ProgressView().controlSize(.small) }
    Button {
      model.goToday()
    } label: {
      Text(lang == .vi ? "Hôm nay" : "Today").font(.inter(13, .semibold, relativeTo: .footnote))
    }
    .buttonStyle(QuietButtonStyle())
    .disabled(model.isCurrentMonth)
    .accessibilityIdentifier("calendar-today")
    Button {
      model.step(-1)
    } label: {
      Image(systemName: "chevron.left").font(.system(size: 14, weight: .semibold))
    }
    .buttonStyle(QuietButtonStyle(circle: true))
    .disabled(!model.hasPrevious)
    .accessibilityLabel(lang == .vi ? "Tháng trước" : "Previous month")
    .accessibilityIdentifier("calendar-previous")
    Button {
      model.step(1)
    } label: {
      Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold))
    }
    .buttonStyle(QuietButtonStyle(circle: true))
    .disabled(!model.hasNext)
    .accessibilityLabel(lang == .vi ? "Tháng sau" : "Next month")
    .accessibilityIdentifier("calendar-next")
  }
}

private struct MonthGrid: View {
  let model: ArchiveMonthModel
  let lang: Lang
  @Binding var selected: String?
  private let gap: CGFloat = 4

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let rows = ArchiveCalendar.visibleRows(month: model.month, today: model.today)
    let maxCount = model.maxCount
    let large = typeSize.isAccessibilitySize
    VStack(spacing: 0) {
      HStack(spacing: gap) {
        ForEach(Array(ArchiveCalendar.weekdayInitials(lang: lang).enumerated()), id: \.offset) { _, initial in
          Text(initial)
            .lineLimit(large ? 1 : nil)
            .minimumScaleFactor(large ? 0.5 : 1)
            .frame(maxWidth: .infinity)
        }
      }
      .font(.inter(12, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .padding(.bottom, Spacing.xs)
      .accessibilityHidden(true)
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        HStack(spacing: gap) {
          ForEach(Array(row.enumerated()), id: \.offset) { _, date in
            DayCell(date: date, model: model, maxCount: maxCount, lang: lang, selected: $selected)
              .frame(maxWidth: .infinity)
          }
        }
      }
    }
    // Wider than any iPhone, so the faces stay the phone size on iPad instead of stretching into bars.
    .frame(maxWidth: 420)
    .frame(maxWidth: .infinity, alignment: .center)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("calendar-grid")
  }
}

private struct DayCell: View {
  let date: String?
  let model: ArchiveMonthModel
  let maxCount: Int
  let lang: Lang
  @Binding var selected: String?

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if let date {
      cell(date)
    } else {
      Color.clear.frame(height: (typeSize.isAccessibilitySize ? largeCellHeight : cellHeight) + 2 * cellInset)
    }
  }

  @ViewBuilder
  private func cell(_ date: String) -> some View {
    let number = Int(date.suffix(2)) ?? 0
    let isToday = date == model.today
    if let summary = model.summaries[date] {
      let level = ArchiveCalendar.heatLevel(count: summary.count, max: maxCount)
      Button {
        selected = date
      } label: {
        face(
          number: number, foreground: ArchiveHeat.foreground(level), background: ArchiveHeat.background(level),
          isToday: isToday, selected: selected == date, hasEdition: true)
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityAddTraits(selected == date ? [.isButton, .isSelected] : .isButton)
      .accessibilityLabel(label(date, summary))
      .accessibilityIdentifier("calendar-day-\(date)")
    } else {
      let waiting = model.isLoading && ArchiveCalendar.isArchiveDate(date, today: model.today)
      face(number: number, foreground: Palette.mutedForeground, background: waiting ? Palette.muted : Color.clear, isToday: isToday, selected: false, hasEdition: false)
        .accessibilityLabel(ArchiveCalendar.dayLong(date, lang: lang))
    }
  }

  private func label(_ date: String, _ summary: ArchiveDaySummary) -> String {
    var out = "\(ArchiveCalendar.dayLong(date, lang: lang)): \(ArchiveCalendar.storiesLabel(summary.count, lang: lang))"
    if let title = summary.leadTitle { out += ". \(title)" }
    return out
  }

  private func face(number: Int, foreground: Color, background: Color, isToday: Bool, selected: Bool, hasEdition: Bool) -> some View {
    let large = typeSize.isAccessibilitySize
    return Text("\(number)")
      .font(hasEdition ? .inter(17, .semibold, relativeTo: .title3) : .inter(14, relativeTo: .callout))
      .monospacedDigit()
      .lineLimit(large ? 1 : nil)
      .minimumScaleFactor(large ? 0.5 : 0.7)
      .foregroundStyle(foreground)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: large ? .center : .topLeading)
      .padding(large ? 2 : 6)
      .overlay(alignment: large ? .bottom : .topTrailing) {
        if isToday { Circle().fill(foreground).frame(width: 5, height: 5).padding(large ? 4 : 6) }
      }
      .frame(height: large ? largeCellHeight : cellHeight)
      .background(background, in: RoundedRectangle(cornerRadius: cellRadius, style: .continuous))
      .overlay {
        if selected || isToday {
          RoundedRectangle(cornerRadius: cellRadius, style: .continuous)
            .strokeBorder(selected ? Palette.accent : Palette.foreground, lineWidth: 2)
        }
      }
      .padding(.vertical, cellInset)
      .contentShape(Rectangle())
  }
}

private struct MonthLegend: View {
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          scale
          today
        }
      } else {
        HStack(spacing: Spacing.md) {
          scale
          today
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      }
    }
    .font(.inter(12, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("calendar-legend")
  }

  private var scale: some View {
    HStack(spacing: 4) {
      Text(lang == .vi ? "Ít" : "Fewer")
      ForEach(0..<5, id: \.self) { level in
        RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
          .fill(ArchiveHeat.background(level))
          .overlay(RoundedRectangle(cornerRadius: Radius.mark, style: .continuous).strokeBorder(Palette.border, lineWidth: 0.5))
          .frame(width: 10, height: 10)
      }
      Text(lang == .vi ? "Nhiều" : "More")
    }
  }

  private var today: some View {
    HStack(spacing: 4) {
      Circle().fill(Palette.foreground).frame(width: 6, height: 6)
      Text(lang == .vi ? "Hôm nay" : "Today")
    }
  }
}

private struct MonthAgenda: View {
  let model: ArchiveMonthModel
  let preview: ArchiveDayPreview
  let lang: Lang
  let selected: String?
  @State private var retrying = false

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let selected, let summary = model.summaries[selected] {
        DayHeading(date: selected, count: summary.count, lang: lang)
      } else if model.agenda.isEmpty {
        if model.failed || retrying {
          LoadFailedView(lang: lang, isRetrying: retrying) {
            retrying = true
            await model.load(lang: lang, force: true)
            retrying = false
          }
          .padding(.vertical, Spacing.lg)
          .accessibilityValue(model.lastError ?? "")
          .accessibilityIdentifier("archive-unavailable")
        } else if model.isLoading {
          ProgressView().frame(maxWidth: .infinity).padding(Spacing.xl)
        } else {
          ArchiveNote(text: lang == .vi ? "Tháng này chưa có tin nào." : "No stories this month yet.")
        }
      }
      if let selected {
        let summary = model.summaries[selected]
        DayTopStories(
          date: selected, summary: summary, leadThumb: summary.flatMap { model.thumb($0) }, preview: preview,
          lang: lang)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("calendar-agenda")
  }
}

/// "Monday, November 30" in the serif face, and a link to the whole day.
private struct DayHeading: View {
  let date: String
  let count: Int
  let lang: Lang

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if typeSize.isAccessibilitySize {
      VStack(alignment: .leading, spacing: 0) {
        heading
        link
      }
    } else {
      HStack(alignment: .center, spacing: Spacing.sm) {
        heading.lineLimit(2)
        Spacer(minLength: Spacing.sm)
        link
      }
    }
  }

  private var heading: some View {
    Text(ArchiveCalendar.dayHeading(date, lang: lang))
      .font(.headline(20, .semibold, relativeTo: .title3))
      .foregroundStyle(Palette.foreground)
      .accessibilityAddTraits(.isHeader)
      .accessibilityIdentifier("calendar-selected-heading")
  }

  private var link: some View {
    NavigationLink(value: Route.day(date: date)) {
      HStack(spacing: 3) {
        Text(ArchiveCalendar.allLabel(count, lang: lang))
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
      }
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.accent)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Xem cả \(count) tin" : count == 1 ? "See the 1 story" : "See all \(count) stories")
    .accessibilityHint(lang == .vi ? "Mở ngày này" : "Opens this day")
    .accessibilityIdentifier("calendar-open-day")
  }
}

/// The day's top stories as compact rows. They read the day page the preview already
/// loads and the stories it already fetches; no row makes a request of its own.
private struct DayTopStories: View {
  let date: String
  let summary: ArchiveDaySummary?
  let leadThumb: URL?
  let preview: ArchiveDayPreview
  let lang: Lang

  static let limit = 5

  private var loaded: Bool { preview.date == date }

  var body: some View {
    let picks = loaded ? Array(preview.highlights.prefix(Self.limit)) : []
    if !picks.isEmpty {
      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(picks.enumerated()), id: \.element.id) { index, pick in
          row(pick, rank: index + 1)
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("calendar-highlights")
    } else if loaded {
      switch preview.phase {
      case .idle, .loaded:
        EmptyView()
      case .loading:
        waiting
      case .empty where summary == nil:
        ArchiveNote(text: lang == .vi ? "Chưa có số báo cho ngày này." : "There is no edition for this day.", systemImage: "calendar")
      case .empty, .failed:
        ArchiveNote(
          text: lang == .vi ? "Không tải được. Kiểm tra kết nối rồi kéo để thử lại." : "Couldn't load. Check your connection and pull to retry.",
          systemImage: "wifi.slash")
      }
    } else {
      waiting
    }
  }

  /// The month already names the day's lead, so the list is not empty while the day page loads.
  @ViewBuilder private var waiting: some View {
    if let summary, let title = summary.leadTitle {
      DayTopRow(
        rank: 1, title: title, tags: summary.tags, storyId: summary.leadId, date: date, meta: nil,
        thumb: leadThumb, peekImage: nil, lang: lang)
    } else {
      ProgressView().frame(maxWidth: .infinity).padding(Spacing.xl)
    }
  }

  private func row(_ pick: ArchiveHighlight, rank: Int) -> some View {
    let item = preview.stories.item(pick.storyId)
    let category = pick.category ?? item?.category
    let meta = ArchiveCalendar.topicSourceLine(
      topic: category.map { Topic.label($0, lang: lang) },
      source: SourceMarks.mark(host: pick.host)?.name ?? pick.host)
    return DayTopRow(
      rank: rank, title: pick.text, tags: item?.tags ?? [], storyId: pick.storyId, date: date, meta: meta,
      thumb: item?.imageUrl == nil ? nil : preview.stories.thumb(pick.storyId),
      peekImage: item?.imageUrl.flatMap(URL.init(string:)), lang: lang)
  }
}

private struct DayTopRow: View {
  let rank: Int
  let title: String
  let tags: [String]
  let storyId: String?
  let date: String
  let meta: String?
  let thumb: URL?
  let peekImage: URL?
  let lang: Lang
  @Environment(\.storyOpener) private var opener
  @Environment(\.dynamicTypeSize) private var typeSize

  private var row: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Text("\(rank)")
        .font(.mono(14, weight: .semibold))
        .foregroundStyle(Palette.mutedForeground)
        .frame(width: 18, alignment: .leading)
        .padding(.top, 2)
      VStack(alignment: .leading, spacing: 4) {
        ArchiveHeadline(text: title, tags: tags, size: 16, weight: .semibold)
          .lineLimit(typeSize.isAccessibilitySize ? nil : 3)
          .multilineTextAlignment(.leading)
        if let meta {
          Text(meta)
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
            .multilineTextAlignment(.leading)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if let thumb, !typeSize.isAccessibilitySize {
        ArchiveThumb(url: thumb, width: 52, height: 52)
      }
    }
    .padding(.vertical, Spacing.md)
    .contentShape(Rectangle())
  }

  private var label: String { [title, meta].compactMap { $0 }.joined(separator: ", ") }

  @ViewBuilder var body: some View {
    if let storyId {
      NavigationLink(value: Route.story(id: storyId)) { row }
        .buttonStyle(.plain)
        .storyPeek(
          id: storyId, lang: lang, title: title, imageURL: peekImage, thumbURL: thumb,
          open: opener.map { opener in { opener.open(.story(id: storyId)) } })
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(label)
        .accessibilityIdentifier("calendar-highlight-\(rank)")
    } else {
      NavigationLink(value: Route.day(date: date)) { row }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(label)
        .accessibilityHint(lang == .vi ? "Mở ngày này" : "Opens this day")
        .accessibilityIdentifier("calendar-highlight-\(rank)")
    }
  }
}

private struct WeekEditionSection: View {
  let week: String?
  let weeks: ArchiveWeeksModel
  let lang: Lang
  @Environment(\.storyOpener) private var opener
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    if let week, let issue = ArchiveCalendar.issue(week), ArchiveCalendar.isLinkedWeek(week, today: weeks.today) {
      let edition = weeks.editions[week]
      let stories = Array((edition?.stories(in: lang) ?? []).prefix(4))
      VStack(alignment: .leading, spacing: Spacing.md) {
        if typeSize.isAccessibilitySize {
          VStack(alignment: .leading, spacing: 0) {
            heading(issue: issue, week: week)
            openIssue(week)
          }
        } else {
          HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
            heading(issue: issue, week: week)
            Spacer(minLength: Spacing.sm)
            openIssue(week)
          }
        }
        if edition == nil {
          ProgressView().frame(maxWidth: .infinity).padding(Spacing.lg)
        } else if stories.isEmpty {
          ArchiveNote(text: lang == .vi ? "Chưa có bản tiếng Việt cho tuần này." : "No English edition for this week yet.")
        } else {
          ArchiveCardPairs(items: stories, columns: typeSize.isAccessibilitySize ? 1 : 2) { story in
            NavigationLink(value: Route.story(id: story.itemId)) {
              ArchiveStoryCard(
                title: story.title(in: lang) ?? "", category: story.category,
                meta: ArchiveCardMeta.line(rank: story.rank, host: story.source),
                imageURL: story.imageUrl.flatMap(URL.init(string:)), style: .tile, lang: lang)
            }
            .buttonStyle(.plain)
            .storyPeek(
              id: story.itemId, lang: lang, title: story.title(in: lang) ?? "",
              imageURL: story.imageUrl.flatMap(URL.init(string:)),
              open: opener.map { opener in { opener.open(.story(id: story.itemId)) } })
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(
              [story.title(in: lang), story.category.map { Topic.label($0, lang: lang) }, SourceMarks.mark(host: story.source)?.name]
                .compactMap { $0 }.joined(separator: ", ")
            )
            .accessibilityIdentifier("calendar-edition-story-\(story.rank)")
          }
        }
      }
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("calendar-edition")
    }
  }

  private func heading(issue: Int, week: String) -> some View {
    VStack(alignment: .leading, spacing: 3) {
      ArchiveSectionLabel(lang == .vi ? "Bản tin tuần" : "Weekly edition")
      Text(
        [ArchiveCalendar.issueLabel(issue, lang: lang), ArchiveWeekStrip.label(week, lang: lang)]
          .compactMap { $0 }.joined(separator: " · ")
      )
      .font(.inter(12, relativeTo: .caption))
      .foregroundStyle(Palette.mutedForeground)
      .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
      .minimumScaleFactor(0.8)
    }
  }

  private func openIssue(_ week: String) -> some View {
    NavigationLink(value: Route.week(id: week)) {
      HStack(spacing: 4) {
        Text(lang == .vi ? "Xem số báo" : "Open issue")
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold))
      }
      .font(.inter(13, .semibold, relativeTo: .footnote))
      .foregroundStyle(Palette.accent)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityIdentifier("calendar-open-edition")
  }
}
