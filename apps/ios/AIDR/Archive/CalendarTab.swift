import AIDRKit
import SwiftUI

/// The month heatmap, like aidr.today/calendar, under a week strip that
/// pages a week at a time. A day selects the highlights under the grid, then
/// that week's edition. A week cell opens the weekly edition.
struct CalendarTab: View {
  let lang: Lang
  @State private var model: ArchiveMonthModel
  @State private var preview: ArchiveDayPreview
  @State private var weeks: ArchiveWeeksModel
  /// The day shown under the grid. Nil until the month's days arrive.
  @State private var selectedDate: String?
  /// The week the strip shows.
  @State private var stripWeek: String?
  /// The strip's last move went to a later week, so the new week comes in
  /// from the trailing edge. Set in the same update as `stripWeek`.
  @State private var stripForward = false
  /// The week the strip last came to rest on, for the haptic.
  @State private var settledWeek: String?
  @Environment(\.scenePhase) private var scenePhase

  init(lang: Lang) {
    self.lang = lang
    _model = State(initialValue: ArchiveMonthModel(lang: lang))
    _preview = State(initialValue: ArchiveDayPreview())
    _weeks = State(initialValue: ArchiveWeeksModel())
    let week = ArchiveCalendar.isoWeek(ofDate: ArchiveCalendar.today())
    _stripWeek = State(initialValue: week)
    _settledWeek = State(initialValue: week)
  }

  /// The week of the selected day, for the edition section.
  private var selectedWeek: String? { selectedDate.flatMap { ArchiveCalendar.isoWeek(ofDate: $0) } }

  /// The months the strip's page touches, so a week across a month edge has
  /// both halves colored.
  private var stripMonths: [String] {
    guard let stripWeek, let dates = ArchiveCalendar.weekDates(stripWeek) else { return [] }
    var out: [String] = []
    for date in dates where !out.contains(ArchiveCalendar.month(of: date)) { out.append(ArchiveCalendar.month(of: date)) }
    return out
  }

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 0) {
          MonthHeader(model: model, lang: lang)
          freshness
            .padding(.top, Spacing.xs)
          WeekStrip(model: model, lang: lang, selected: $selectedDate, week: stripWeek, forward: stripForward, step: { stepWeek($0) })
            .padding(.top, Spacing.md)
          MonthGrid(model: model, lang: lang, selected: $selectedDate)
            .padding(.top, Spacing.lg)
          MonthLegend(maxCount: model.maxCount, lang: lang)
            .padding(.top, Spacing.md)
          MonthAgenda(model: model, preview: preview, lang: lang, selected: selectedDate)
            .padding(.top, Spacing.xl)
          WeekEditionSection(week: selectedWeek, weeks: weeks, lang: lang)
            .padding(.top, Spacing.xl)
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.bottom, Spacing.xxl)
      }
      .background(Palette.background)
      .statusBarBackdrop()
      .toolbar(.hidden, for: .navigationBar)
      .refreshable { await model.load(lang: lang, force: true) }
      .routeDestinations(lang: lang)
    }
    .task(id: ArchiveLoadKey(page: model.month, lang: lang)) { await model.load(lang: lang) }
    .task(id: ArchiveLoadKey(page: selectedDate ?? "", lang: lang)) {
      guard let date = selectedDate else { return }
      await preview.load(date: date, lang: lang)
    }
    .task(id: selectedWeek ?? "") {
      guard let week = selectedWeek, ArchiveCalendar.issue(week) != nil else { return }
      await weeks.ensure(week)
    }
    .task(id: stripMonths) {
      for month in stripMonths { await model.prefetch(month: month) }
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await model.load(lang: lang) } }
    }
    .onChange(of: model.agenda.map(\.date), initial: true) { _, dates in
      // Keep a day the reader picked while it is in the month shown; a new
      // month (arrows, Today) selects its newest day once its days arrive.
      if let selectedDate, model.monthDates.contains(selectedDate) { return }
      if let first = dates.first { selectedDate = first }
    }
    .onChange(of: selectedDate) { _, date in
      guard let date else { return }
      let month = ArchiveCalendar.month(of: date)
      if month != model.month { model.show(month: month) }
      if let week = ArchiveCalendar.isoWeek(ofDate: date), week != stripWeek {
        stripForward = week > (stripWeek ?? "")
        withAnimation(Motion.spring) { stripWeek = week }
        settle()
      }
    }
    .sensoryFeedback(.selection, trigger: settledWeek) { old, new in
      old != nil && new != nil
    }
  }

  /// The strip came to rest on a week: the selection follows it, keeping
  /// its weekday, never past today.
  private func settle() {
    guard let week = stripWeek else { return }
    settledWeek = week
    // Before the month's days arrive the selection is the agenda's to make.
    guard let current = selectedDate else { return }
    if ArchiveCalendar.isoWeek(ofDate: current) == week { return }
    if let next = ArchiveWeekStrip.selection(in: week, keeping: current, today: model.today) {
      selectedDate = next
    }
  }

  /// The strip's arrows and swipes: one week back or forward, inside the strip's range.
  private func stepWeek(_ delta: Int) {
    guard let current = stripWeek, let shifted = ArchiveCalendar.shiftWeek(current, delta),
      let next = ArchiveWeekStrip.clamp(shifted, today: model.today), next != current
    else { return }
    stripForward = delta > 0
    withAnimation(Motion.spring) { stripWeek = next }
    settle()
  }

  private var freshness: some View {
    ArchiveFreshness(updatedAt: model.updatedAt, offline: model.isOffline, lang: lang, detail: model.lastError)
  }
}

private let cellHeight: CGFloat = 52
private let cellRadius: CGFloat = 12

private struct MonthHeader: View {
  let model: ArchiveMonthModel
  let lang: Lang

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Text(ArchiveCalendar.monthTitle(model.month, lang: lang))
        .font(.headline(26, .semibold, relativeTo: .title))
        .tracking(-0.5)
        .foregroundStyle(Palette.foreground)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .accessibilityAddTraits(.isHeader)
        .accessibilityIdentifier("calendar-month")
      Spacer(minLength: Spacing.sm)
      if model.isLoading { ProgressView().controlSize(.small) }
      Button {
        model.goToday()
      } label: {
        Text(lang == .vi ? "Hôm nay" : "Today").font(.inter(13, .semibold, relativeTo: .footnote))
      }
      .aidrGlassButton()
      .disabled(model.isCurrentMonth)
      .accessibilityIdentifier("calendar-today")
      Button {
        model.step(-1)
      } label: {
        Image(systemName: "chevron.left").font(.system(size: 14, weight: .semibold))
      }
      .aidrGlassButton()
      .buttonBorderShape(.circle)
      .disabled(!model.hasPrevious)
      .accessibilityLabel(lang == .vi ? "Tháng trước" : "Previous month")
      .accessibilityIdentifier("calendar-previous")
      Button {
        model.step(1)
      } label: {
        Image(systemName: "chevron.right").font(.system(size: 14, weight: .semibold))
      }
      .aidrGlassButton()
      .buttonBorderShape(.circle)
      .disabled(!model.hasNext)
      .accessibilityLabel(lang == .vi ? "Tháng sau" : "Next month")
      .accessibilityIdentifier("calendar-next")
    }
    .tint(Palette.foreground)
    .padding(.top, Spacing.md)
  }
}

private let stripHeight: CGFloat = 64

/// One week of days; a swipe steps a week back or forward, and the arrows do
/// the same. It ends at the current week, so there is no future week to swipe
/// to. There is no scroll view: the shown week is the only page, so nothing
/// can leave it resting part way between two weeks.
private struct WeekStrip: View {
  let model: ArchiveMonthModel
  let lang: Lang
  @Binding var selected: String?
  let week: String?
  /// The new week comes in from the trailing edge.
  let forward: Bool
  let step: (Int) -> Void

  var body: some View {
    let weeks = ArchiveWeekStrip.weeks(today: model.today)
    let shown = week ?? weeks.last
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: Spacing.sm) {
        Text(shown.flatMap { ArchiveWeekStrip.label($0, lang: lang) } ?? "")
          .font(.mono(12, weight: .semibold))
          .tracking(0.6)
          .foregroundStyle(Palette.foreground)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .contentTransition(.numericText())
          .accessibilityIdentifier("calendar-strip-label")
        Spacer(minLength: Spacing.sm)
        Button {
          step(-1)
        } label: {
          Image(systemName: "chevron.left").font(.system(size: 13, weight: .semibold))
        }
        .aidrGlassButton()
        .buttonBorderShape(.circle)
        .disabled(shown == nil || shown == weeks.first)
        .accessibilityLabel(lang == .vi ? "Tuần trước" : "Previous week")
        .accessibilityIdentifier("calendar-strip-previous")
        Button {
          step(1)
        } label: {
          Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold))
        }
        .aidrGlassButton()
        .buttonBorderShape(.circle)
        .disabled(shown == nil || shown == weeks.last)
        .accessibilityLabel(lang == .vi ? "Tuần sau" : "Next week")
        .accessibilityIdentifier("calendar-strip-next")
      }
      .tint(Palette.foreground)
      ZStack {
        if let shown {
          WeekStripPage(week: shown, model: model, lang: lang, selected: $selected)
            .id(shown)
            // The new week slides in from the side it lies on; the old one
            // fades. Only the insertion depends on the direction, which is
            // set in the same update as the week.
            .transition(
              .asymmetric(
                insertion: .move(edge: forward ? .trailing : .leading).combined(with: .opacity),
                removal: .opacity))
        }
      }
      .frame(maxWidth: .infinity)
      .frame(height: stripHeight)
      .contentShape(Rectangle())
      // Simultaneous, so a vertical drag that starts on the strip still
      // scrolls the page. Only a mostly sideways drag steps a week.
      .simultaneousGesture(
        DragGesture(minimumDistance: 20)
          .onEnded { drag in
            let dx = drag.translation.width
            guard abs(dx) > 40, abs(dx) > abs(drag.translation.height) * 1.5 else { return }
            step(dx < 0 ? 1 : -1)
          }
      )
      // .contain keeps each day's own identifier instead of overwriting it.
      .accessibilityElement(children: .contain)
      .accessibilityIdentifier("calendar-strip")
    }
  }
}

private struct WeekStripPage: View {
  let week: String
  let model: ArchiveMonthModel
  let lang: Lang
  @Binding var selected: String?

  var body: some View {
    HStack(spacing: 6) {
      ForEach(ArchiveCalendar.weekDates(week) ?? [], id: \.self) { date in
        StripDay(date: date, model: model, lang: lang, selected: $selected)
      }
    }
  }
}

private struct StripDay: View {
  let date: String
  let model: ArchiveMonthModel
  let lang: Lang
  @Binding var selected: String?

  var body: some View {
    let open = ArchiveCalendar.isArchiveDate(date, today: model.today)
    let summary = model.summaries[date]
    let level = summary.map { ArchiveCalendar.heatLevel(count: $0.count, max: max(model.maxCount, $0.count)) } ?? 0
    let ink = summary == nil ? Palette.mutedForeground : ArchiveHeat.foreground(level)
    let isSelected = selected == date
    let shape = RoundedRectangle(cornerRadius: 14, style: .continuous)
    Button {
      withAnimation(Motion.quick) { selected = date }
    } label: {
      VStack(spacing: 3) {
        Text(ArchiveCalendar.weekdayShort(date, lang: lang).uppercased())
          .font(.mono(10, weight: .medium))
          .foregroundStyle(ink.opacity(0.8))
        Text("\(Int(date.suffix(2)) ?? 0)")
          .font(.inter(17, .semibold, relativeTo: .body))
          .monospacedDigit()
          .foregroundStyle(ink)
        Circle()
          .fill(date == model.today ? ink : Color.clear)
          .frame(width: 4, height: 4)
      }
      .lineLimit(1)
      .minimumScaleFactor(0.7)
      .frame(maxWidth: .infinity)
      .frame(height: stripHeight)
      .background(open ? (summary == nil ? Palette.muted : ArchiveHeat.background(level)) : Color.clear, in: shape)
      .overlay {
        if !open {
          shape.strokeBorder(Palette.mutedForeground.opacity(0.35), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
        }
      }
      .overlay {
        if isSelected { shape.strokeBorder(Palette.accent, lineWidth: 2) }
      }
      .contentShape(shape)
    }
    .buttonStyle(.plain)
    .disabled(!open)
    .accessibilityElement(children: .ignore)
    .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    .accessibilityLabel(label(summary))
    .accessibilityIdentifier("calendar-strip-day-\(date)")
  }

  private func label(_ summary: ArchiveDaySummary?) -> String {
    let day = ArchiveCalendar.dayLong(date, lang: lang)
    guard let summary else { return day }
    return "\(day): \(ArchiveCalendar.storiesLabel(summary.count, lang: lang))"
  }
}

private struct MonthGrid: View {
  let model: ArchiveMonthModel
  let lang: Lang
  @Binding var selected: String?
  private let gap: CGFloat = 4
  private let weekColumn: CGFloat = 46

  var body: some View {
    let rows = ArchiveCalendar.monthRows(model.month)
    let maxCount = model.maxCount
    VStack(spacing: gap) {
      HStack(spacing: gap) {
        Text(lang == .vi ? "Tuần" : "Wk").frame(width: weekColumn)
        ForEach(Array(ArchiveCalendar.weekdayInitials(lang: lang).enumerated()), id: \.offset) { _, initial in
          Text(initial).frame(maxWidth: .infinity)
        }
      }
      .font(.mono(11))
      .foregroundStyle(Palette.mutedForeground)
      .accessibilityHidden(true)
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        HStack(spacing: gap) {
          WeekCell(week: row.compactMap { $0 }.first.flatMap { ArchiveCalendar.isoWeek(ofDate: $0) }, today: model.today, lang: lang)
            .frame(width: weekColumn)
          ForEach(Array(row.enumerated()), id: \.offset) { _, date in
            DayCell(date: date, model: model, maxCount: maxCount, lang: lang, selected: $selected)
              .frame(maxWidth: .infinity)
          }
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("calendar-grid")
  }
}

/// "W44" in English; Vietnamese has "Tuần" in the column header, so just "44".
private func weekLabel(_ week: String, lang: Lang) -> String {
  let number = ArchiveCalendar.weekNumber(week)
  return lang == .vi ? String(number.dropFirst()) : number
}

private struct WeekCell: View {
  let week: String?
  let today: String
  let lang: Lang

  var body: some View {
    if let week {
      if ArchiveCalendar.isLinkedWeek(week, today: today), let issue = ArchiveCalendar.issue(week) {
        NavigationLink(value: Route.week(id: week)) {
          VStack(spacing: 2) {
            Text(weekLabel(week, lang: lang))
              .font(.mono(11, weight: .semibold))
              .foregroundStyle(Palette.foreground)
            Text(ArchiveCalendar.issueLabel(issue, lang: lang))
              .font(.mono(9))
              .foregroundStyle(Palette.accent)
          }
          .frame(maxWidth: .infinity)
          .frame(height: cellHeight)
          .overlay(
            RoundedRectangle(cornerRadius: cellRadius, style: .continuous).strokeBorder(Palette.border, lineWidth: 1)
          )
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(
          lang == .vi
            ? "Bản tin tuần: \(ArchiveCalendar.issueLabel(issue, lang: lang)), \(ArchiveCalendar.weekRange(week, lang: lang) ?? week)"
            : "Weekly edition: \(ArchiveCalendar.issueLabel(issue, lang: lang)), \(ArchiveCalendar.weekRange(week, lang: lang) ?? week)"
        )
        .accessibilityIdentifier("calendar-week-\(week)")
      } else {
        Text(weekLabel(week, lang: lang))
          .font(.mono(11))
          .foregroundStyle(Palette.mutedForeground)
          .frame(maxWidth: .infinity)
          .frame(height: cellHeight)
          .overlay(dashed)
          .accessibilityHidden(true)
      }
    } else {
      Color.clear.frame(height: cellHeight)
    }
  }

  private var dashed: some View {
    RoundedRectangle(cornerRadius: cellRadius, style: .continuous)
      .strokeBorder(Palette.mutedForeground.opacity(0.35), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
  }
}

private struct DayCell: View {
  let date: String?
  let model: ArchiveMonthModel
  let maxCount: Int
  let lang: Lang
  @Binding var selected: String?

  var body: some View {
    if let date {
      cell(date)
    } else {
      Color.clear.frame(height: cellHeight)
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
          isToday: isToday, selected: selected == date, dashed: false)
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityAddTraits(.isButton)
      .accessibilityLabel(label(date, summary))
      .accessibilityIdentifier("calendar-day-\(date)")
    } else {
      let waiting = model.isLoading && ArchiveCalendar.isArchiveDate(date, today: model.today)
      face(number: number, foreground: Palette.mutedForeground, background: waiting ? Palette.muted : Color.clear, isToday: isToday, selected: false, dashed: !waiting)
        .accessibilityLabel(ArchiveCalendar.dayLong(date, lang: lang))
    }
  }

  private func label(_ date: String, _ summary: ArchiveDaySummary) -> String {
    var out = "\(ArchiveCalendar.dayLong(date, lang: lang)): \(ArchiveCalendar.storiesLabel(summary.count, lang: lang))"
    if let title = summary.leadTitle { out += ". \(title)" }
    return out
  }

  private func face(number: Int, foreground: Color, background: Color, isToday: Bool, selected: Bool, dashed: Bool) -> some View {
    Text("\(number)")
      .font(.inter(14, .semibold, relativeTo: .callout))
      .monospacedDigit()
      .minimumScaleFactor(0.7)
      .foregroundStyle(foreground)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .padding(7)
      .overlay(alignment: .topTrailing) {
        if isToday { Circle().fill(foreground).frame(width: 5, height: 5).padding(7) }
      }
      .frame(height: cellHeight)
      .background(background, in: RoundedRectangle(cornerRadius: cellRadius, style: .continuous))
      .overlay {
        if dashed {
          RoundedRectangle(cornerRadius: cellRadius, style: .continuous)
            .strokeBorder(Palette.mutedForeground.opacity(0.35), style: StrokeStyle(lineWidth: 1, dash: [3, 3]))
        }
      }
      .overlay {
        if selected || isToday {
          RoundedRectangle(cornerRadius: cellRadius, style: .continuous)
            .strokeBorder(selected ? Palette.accent : Palette.foreground, lineWidth: 2)
        }
      }
      .contentShape(Rectangle())
  }
}

private struct MonthLegend: View {
  let maxCount: Int
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: 6) {
        Text(lang == .vi ? "Ít" : "Fewer")
        ForEach(0..<5, id: \.self) { level in
          RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(ArchiveHeat.background(level))
            .overlay(RoundedRectangle(cornerRadius: 3, style: .continuous).strokeBorder(Palette.border, lineWidth: 0.5))
            .frame(width: 12, height: 12)
        }
        Text(lang == .vi ? "Nhiều tin" : "More stories")
        if maxCount > 0 {
          Text(lang == .vi ? "(tối đa \(maxCount))" : "(up to \(maxCount))")
        }
      }
      HStack(spacing: Spacing.lg) {
        HStack(spacing: 6) {
          RoundedRectangle(cornerRadius: 3, style: .continuous)
            .strokeBorder(Palette.mutedForeground.opacity(0.5), style: StrokeStyle(lineWidth: 1, dash: [2, 2]))
            .frame(width: 12, height: 12)
          Text(lang == .vi ? "Chưa có số báo" : "No edition")
        }
        HStack(spacing: 6) {
          Circle().fill(Palette.foreground).frame(width: 6, height: 6)
          Text(lang == .vi ? "Hôm nay" : "Today")
        }
      }
    }
    .font(.inter(12, relativeTo: .caption))
    .foregroundStyle(Palette.mutedForeground)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("calendar-legend")
  }
}

private struct MonthAgenda: View {
  let model: ArchiveMonthModel
  let preview: ArchiveDayPreview
  let lang: Lang
  let selected: String?
  /// A Try again is running: the failed view stays up with its spinner,
  /// since the model clears its failure when the load starts.
  @State private var retrying = false

  /// The highlight cards below already carry the day's headlines.
  private var highlightsShown: Bool {
    selected != nil && preview.date == selected && preview.phase == .loaded && !preview.highlights.isEmpty
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      ArchiveSectionLabel(lang == .vi ? "Nổi bật trong ngày" : "Highlights of the day")
        .padding(.bottom, Spacing.xs)
      if let selected, let summary = model.summaries[selected] {
        AgendaRow(summary: summary, thumb: model.thumb(summary), lang: lang, compact: highlightsShown)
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
      if let selected, preview.date == selected {
        DayHighlights(preview: preview, lang: lang, expectsStories: model.summaries[selected] != nil)
          .padding(.top, Spacing.md)
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("calendar-agenda")
  }
}

/// The selected day's highlights as cards: the first one large, the rest two
/// to a row.
private struct DayHighlights: View {
  let preview: ArchiveDayPreview
  let lang: Lang
  /// The month already counts stories for this day, so "no edition" would be wrong.
  let expectsStories: Bool

  var body: some View {
    let picks = preview.highlights
    switch preview.phase {
    case .idle:
      EmptyView()
    case .empty where !expectsStories:
      ArchiveNote(text: lang == .vi ? "Chưa có số báo cho ngày này." : "There is no edition for this day.", systemImage: "calendar")
    case .empty, .failed:
      ArchiveNote(
        text: lang == .vi ? "Không tải được. Kiểm tra kết nối rồi kéo để thử lại." : "Couldn't load. Check your connection and pull to retry.",
        systemImage: "wifi.slash")
    case .loading, .loaded:
      if picks.isEmpty {
        if preview.phase == .loading {
          ProgressView().frame(maxWidth: .infinity).padding(Spacing.xl)
        }
      } else {
        VStack(alignment: .leading, spacing: Spacing.md) {
          HighlightCard(pick: picks[0], rank: 1, style: .hero, stories: preview.stories, lang: lang)
          ArchiveCardPairs(items: Array(picks.dropFirst().enumerated())) { entry in
            HighlightCard(pick: entry.element, rank: entry.offset + 2, style: .tile, stories: preview.stories, lang: lang)
          }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("calendar-highlights")
      }
    }
  }
}

private struct HighlightCard: View {
  let pick: ArchiveHighlight
  let rank: Int
  let style: ArchiveStoryCard.Style
  let stories: ArchiveStories
  let lang: Lang

  var body: some View {
    let item = stories.item(pick.storyId)
    let card = ArchiveStoryCard(
      title: pick.text, tags: item?.tags ?? [], category: pick.category ?? item?.category,
      meta: ArchiveCardMeta.line(rank: rank, host: pick.host),
      imageURL: item?.imageUrl.flatMap(URL.init(string:)), titleLines: style == .hero ? 5 : 4, style: style,
      lang: lang)
    if let id = pick.storyId {
      NavigationLink(value: Route.story(id: id)) { card }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(pick.text)
        .accessibilityIdentifier("calendar-highlight-\(rank)")
    } else {
      card
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pick.text)
        .accessibilityIdentifier("calendar-highlight-\(rank)")
    }
  }
}

/// The weekly edition of the selected day's week, its top four stories as
/// cards, and a link to the whole issue.
private struct WeekEditionSection: View {
  let week: String?
  let weeks: ArchiveWeeksModel
  let lang: Lang

  var body: some View {
    if let week, let issue = ArchiveCalendar.issue(week), ArchiveCalendar.isLinkedWeek(week, today: weeks.today) {
      let edition = weeks.editions[week]
      let stories = Array((edition?.stories(in: lang) ?? []).prefix(4))
      VStack(alignment: .leading, spacing: Spacing.md) {
        HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
          VStack(alignment: .leading, spacing: 3) {
            ArchiveSectionLabel(lang == .vi ? "Bản tin tuần" : "Weekly edition")
            Text(
              [ArchiveCalendar.issueLabel(issue, lang: lang), ArchiveWeekStrip.label(week, lang: lang)]
                .compactMap { $0 }.joined(separator: " · ")
            )
            .font(.mono(11))
            .foregroundStyle(Palette.mutedForeground)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
          }
          Spacer(minLength: Spacing.sm)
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
        if edition == nil {
          ProgressView().frame(maxWidth: .infinity).padding(Spacing.lg)
        } else if stories.isEmpty {
          ArchiveNote(text: lang == .vi ? "Chưa có bản tiếng Việt cho tuần này." : "No English edition for this week yet.")
        } else {
          ArchiveCardPairs(items: stories) { story in
            NavigationLink(value: Route.story(id: story.itemId)) {
              ArchiveStoryCard(
                title: story.title(in: lang) ?? "", category: story.category,
                meta: ArchiveCardMeta.line(rank: story.rank, host: story.source),
                imageURL: story.imageUrl.flatMap(URL.init(string:)), style: .tile, lang: lang)
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(
              [story.title(in: lang), story.category.map { Topic.label($0, lang: lang) }, story.source]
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
}

private struct AgendaRow: View {
  let summary: ArchiveDaySummary
  let thumb: URL?
  let lang: Lang
  /// Date, count and chevron only: the highlights under the row show the headlines.
  var compact = false

  var body: some View {
    NavigationLink(value: Route.day(date: summary.date)) {
      HStack(alignment: compact ? .center : .top, spacing: 14) {
        VStack(spacing: 2) {
          Text("\(Int(summary.date.suffix(2)) ?? 0)")
            .font(.headline(26, .medium, relativeTo: .title))
            .tracking(-0.5)
            .monospacedDigit()
            .foregroundStyle(Palette.foreground)
          Text(ArchiveCalendar.weekdayShort(summary.date, lang: lang).uppercased())
            .font(.mono(11))
            .tracking(1.1)
            .foregroundStyle(Palette.mutedForeground)
        }
        .frame(width: 44)
        VStack(alignment: .leading, spacing: 4) {
          if compact {
            Text(ArchiveCalendar.storiesLabel(summary.count, lang: lang))
              .font(.inter(15, .medium, relativeTo: .body))
              .foregroundStyle(Palette.foreground)
          } else if let title = summary.leadTitle {
            ArchiveHeadline(text: title, tags: summary.tags, size: 15, weight: .medium)
              .lineLimit(3)
              .multilineTextAlignment(.leading)
          } else {
            Text(lang == .vi ? "Xem các tin trong ngày" : "See the day's stories")
              .font(.inter(15, .medium, relativeTo: .body))
              .foregroundStyle(Palette.foreground)
          }
          if !compact {
            Text(ArchiveCalendar.storiesLabel(summary.count, lang: lang))
              .font(.inter(13, relativeTo: .footnote))
              .foregroundStyle(Palette.mutedForeground)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        if let thumb, !compact {
          ArchiveThumb(url: thumb, width: 72, height: 54, radius: 10)
        }
        Image(systemName: "chevron.right")
          .font(.system(size: 13, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .frame(height: compact ? nil : 54)
          .accessibilityHidden(true)
      }
      .padding(.vertical, 12)
      .overlay(alignment: .bottom) { ArchiveHairline() }
      .contentShape(Rectangle())
    }
    .buttonStyle(PressableRowStyle())
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isButton)
    .accessibilityHint(lang == .vi ? "Mở ngày này" : "Opens this day")
    .accessibilityIdentifier("calendar-open-day")
  }
}
