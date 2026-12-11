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
        BriefMark()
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
      if cover.noTopicMatch {
        NoTopicMatch(
          lang: lang,
          text: lang == .vi
            ? "Bản tin hôm nay không có tin nào về chủ đề của bạn." : "No story in today’s brief is on your topics.",
          idPrefix: "brief-cover"
        )
        .frame(maxHeight: .infinity, alignment: .top)
        .padding(.top, Spacing.xl)
      } else if cover.storyCount == 0 {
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
      HStack(spacing: Spacing.sm) {
        Image(systemName: "chevron.up")
          .symbolEffect(.pulse, isActive: Motion.enabled)
        Text(lang == .vi ? "Vuốt lên để đọc" : "Swipe up to read")
      }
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
    if cover.noTopicMatch { return lang == .vi ? "0 tin" : "0 stories" }
    return lang == .vi
      ? "\(cover.storyCount) tin · \(cover.minutes) phút đọc"
      : "\(cover.storyCount) stories · \(cover.minutes) min read"
  }
}

/// The yellow ";" mark.
struct BriefMark: View {
  var size: CGFloat = 22

  var body: some View {
    Text(";")
      .font(.inter(size * 0.72, .bold))
      .foregroundStyle(Palette.signalInk)
      .frame(width: size, height: size)
      .background(Palette.signal, in: RoundedRectangle(cornerRadius: Radius.mark, style: .continuous))
      .accessibilityHidden(true)
  }
}
