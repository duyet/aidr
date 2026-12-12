import AIDRKit
import SwiftUI

/// Page one: the day block of Today, drawn large, and the day's first
/// stories with their pictures. Each opens its page.
struct BriefCoverPage: View {
  let cover: BriefCover
  let lang: Lang
  let offline: Bool
  /// The feed's own update time, for the freshness line.
  let updatedAt: Date?
  /// Today's stories already read, hidden or not.
  var readCount = 0
  let insets: EdgeInsets
  let onOpen: (String) -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Spacing.sm) {
        BrandMark()
        Text("AI;DR")
          .font(.inter(19, .semibold, relativeTo: .title3))
          .tracking(-0.3)
          .foregroundStyle(Palette.foreground)
        Spacer()
        ContributeButton(lang: lang, title: lang == .vi ? "Gợi ý tin" : "Suggest a story")
          .controlSize(.small)
          .accessibilityIdentifier("brief-contribute")
      }
      dateBlock
        .padding(.top, Spacing.xl)
      metaLine
        .padding(.top, Spacing.sm)
      if cover.storyCount == 0 {
        BriefCaughtUp(lang: lang, readCount: readCount, idPrefix: "brief-cover")
          .frame(maxHeight: .infinity, alignment: .top)
          .padding(.top, Spacing.xl)
      } else {
        if readCount > 0 {
          BriefShowReadToggle(lang: lang, readCount: readCount, identifier: "brief-cover-show-read")
            .padding(.top, Spacing.md)
        }
        BriefTopStories(stories: cover.top, lang: lang, idPrefix: "brief-cover-thumb", onOpen: onOpen)
          .frame(maxHeight: .infinity, alignment: .top)
          .padding(.top, Spacing.xl)
      }
      BriefSwipeHint(text: lang == .vi ? "Vuốt lên để đọc" : "Swipe up to read")
        .font(.inter(14, .medium, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, Spacing.sm)
        .frame(maxWidth: .infinity)
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, insets.top + 28)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-cover")
  }

  /// "29" with the weekday and month beside it, or under it when the text is large.
  private var dateBlock: some View {
    let number = Text(cover.day)
      .font(.headline(96, .bold, relativeTo: .largeTitle))
      .tracking(-4)
      .monospacedDigit()
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .foregroundStyle(Palette.foreground)
    // The kit's line is upper case ("THURSDAY · DECEMBER 2026"); read it in sentence case.
    let line = cover.line.capitalized(with: Locale(identifier: lang == .vi ? "vi_VN" : "en_US"))
    let parts = line.components(separatedBy: " · ")
    let caption = VStack(alignment: .leading, spacing: 2) {
      Text(parts.first ?? line)
        .font(.inter(15, .semibold, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
      if parts.count > 1 {
        Text(parts.dropFirst().joined(separator: " · "))
          .font(.inter(15, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    return ViewThatFits(in: .horizontal) {
      HStack(alignment: .lastTextBaseline, spacing: Spacing.md) {
        number.accessibilityIdentifier("brief-cover-day")
        caption
      }
      VStack(alignment: .leading, spacing: Spacing.xs) {
        number.accessibilityIdentifier("brief-cover-day")
        caption
      }
    }
  }

  /// "8 stories · 2 min read" and the freshness line, on one line when they fit.
  private var metaLine: some View {
    let metaText = Text(meta)
      .font(.inter(13, .medium, relativeTo: .footnote))
      .foregroundStyle(Palette.mutedForeground)
    return ViewThatFits(in: .horizontal) {
      HStack(spacing: Spacing.md) {
        metaText
        freshness
      }
      VStack(alignment: .leading, spacing: Spacing.xs) {
        metaText
        freshness
      }
    }
  }

  /// Refreshes every minute; offline it is the shared offline line.
  @ViewBuilder private var freshness: some View {
    if offline {
      OfflineBanner(savedAt: updatedAt, lang: lang, identifier: "brief-freshness")
    } else {
      onlineFreshness
    }
  }

  private var onlineFreshness: some View {
    TimelineView(.everyMinute) { context in
      if let text = FreshnessLabel.line(
        updatedAt: updatedAt, offline: offline, lang: lang, now: context.date)
      {
        Label(text, systemImage: offline ? "wifi.slash" : "clock")
          .font(.inter(12.5, .medium, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityIdentifier("brief-freshness")
      }
    }
  }

  private var meta: String {
    lang == .vi
      ? "\(cover.storyCount) tin · \(cover.minutes) phút đọc"
      : "\(cover.storyCount) stories · \(cover.minutes) min read"
  }
}

/// "Swipe up to read" with its chevron. The chevron pulses three times each
/// time the page comes into view, then rests. A pulse that never stopped kept
/// the app drawing for as long as the page was up (Feed idle, apps/ios/perf/README.md).
struct BriefSwipeHint: View {
  let text: String
  @State private var arrivals = 0

  var body: some View {
    HStack(spacing: Spacing.sm) {
      Image(systemName: "chevron.up")
        .symbolEffect(.pulse, options: .repeat(3), value: arrivals)
      Text(text)
    }
    .onAppear { if Motion.enabled { arrivals += 1 } }
  }
}
