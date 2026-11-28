import AIDRKit
import SwiftUI

/// The page that opens an older day: "Thứ Sáu, 27/11 · 54 tin". It is the
/// seam between two editions, so it is quiet and plain: the date, how many
/// stories the day had, and the way on.
struct BriefDayPage: View {
  let header: BriefDayHeader
  let lang: Lang
  let insets: EdgeInsets
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Spacing.sm) {
        BriefMark()
        Text("AI;DR")
          .font(.inter(19, .semibold, relativeTo: .title3))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
        Spacer()
      }
      .padding(.trailing, BriefCustomizeButton.reserved)
      Spacer(minLength: Spacing.xl)
      Text(lang == .vi ? "TRƯỚC ĐÓ" : "EARLIER")
        .font(.mono(12, weight: .semibold))
        .tracking(1.3)
        .foregroundStyle(Palette.mutedForeground)
      Text(header.title)
        .font(.headline(46, .semibold, relativeTo: .largeTitle))
        .tracking(-1.2)
        .lineLimit(3)
        .minimumScaleFactor(0.6)
        .foregroundStyle(Palette.foreground)
        .padding(.top, Spacing.sm)
        .accessibilityIdentifier("brief-day-title")
      HStack(spacing: 7) {
        Circle().fill(Palette.signal).frame(width: 8, height: 8)
        Text(header.detail.uppercased(with: Locale(identifier: lang == .vi ? "vi_VN" : "en_US")))
          .font(.mono(13, weight: .semibold))
          .tracking(1.3)
          .foregroundStyle(Palette.accent)
      }
      .padding(.top, Spacing.md)
      Rectangle().fill(Palette.border).frame(height: 0.5).padding(.vertical, Spacing.xl)
      NavigationLink(value: Route.day(date: header.date)) {
        Label(allStories, systemImage: "list.bullet")
          .font(.inter(16, .medium, relativeTo: .body))
          .padding(.horizontal, Spacing.xs)
      }
      .buttonStyle(.glass)
      .controlSize(.large)
      .accessibilityIdentifier("brief-day-open")
      Spacer(minLength: Spacing.xl)
      HStack(spacing: Spacing.sm) {
        Image(systemName: "chevron.up")
          .symbolEffect(.pulse, isActive: !reduceMotion)
        Text(lang == .vi ? "Vuốt lên để đọc \(header.shown) tin chính" : "Swipe up for the top \(header.shown)")
      }
      .font(.inter(14, .medium, relativeTo: .subheadline))
      .foregroundStyle(Palette.mutedForeground)
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, insets.top + 28)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background {
      Palette.background
        .overlay(alignment: .bottomTrailing) {
          Text(";")
            .font(.inter(300, .bold))
            .foregroundStyle(Palette.signal.opacity(0.12))
            .offset(x: 24, y: 80)
            .accessibilityHidden(true)
        }
        .clipped()
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-day")
  }

  private var allStories: String {
    lang == .vi ? "Xem cả \(header.count) tin" : "All \(header.count) stories"
  }
}

/// The last page: older days are still loading, could not load, or run out.
struct BriefTailPage: View {
  let state: BriefTail
  let lang: Lang
  let insets: EdgeInsets
  let onRetry: () -> Void

  var body: some View {
    VStack(spacing: Spacing.lg) {
      switch state {
      case .loading:
        ProgressView().controlSize(.large)
        Text(lang == .vi ? "Đang tải ngày trước…" : "Loading the day before…")
          .font(.inter(15, .medium, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
      case .failed:
        Image(systemName: "wifi.slash")
          .font(.system(size: 28, weight: .medium))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
        Text(lang == .vi ? "Không tải được ngày trước" : "Couldn’t load the day before")
          .font(.headline(22, .semibold, relativeTo: .title3))
          .foregroundStyle(Palette.foreground)
        Button(action: onRetry) {
          Text(lang == .vi ? "Thử lại" : "Try again")
            .font(.inter(16, .semibold, relativeTo: .body))
            .padding(.horizontal, Spacing.xs)
        }
        .buttonStyle(.glass)
        .controlSize(.large)
        .accessibilityIdentifier("brief-tail-retry")
      case .start:
        BriefMark(size: 34)
        Text(lang == .vi ? "Đây là số đầu tiên" : "This is where AI;DR begins")
          .font(.headline(24, .semibold, relativeTo: .title2))
          .multilineTextAlignment(.center)
          .foregroundStyle(Palette.foreground)
        Text(startLine)
          .font(.mono(12, weight: .medium))
          .tracking(1)
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, insets.top)
    .padding(.bottom, insets.bottom)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Palette.background)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-tail")
  }

  private var startLine: String {
    "\(ArchiveCalendar.dayLong(ArchiveCalendar.firstDate, lang: lang)), \(ArchiveCalendar.firstDate.prefix(4))"
  }
}
