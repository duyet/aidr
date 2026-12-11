import AIDRKit
import SwiftUI

/// The last page of today's brief: you are caught up, when it was last
/// checked, how many of the last 7 days you read, and Share. Older days wait
/// below it.
struct BriefEndPage: View {
  let date: String?
  let lang: Lang
  let readDays: BriefReadDays
  let offline: Bool
  let updatedAt: Date?
  /// Older days follow this page.
  let hasEarlier: Bool
  /// Today's stories already read, hidden or not.
  var readCount = 0
  let insets: EdgeInsets
  let onRestart: () -> Void

  var body: some View {
    let today = BriefReadDays.key(for: .now)
    VStack(alignment: .leading, spacing: 0) {
      Spacer(minLength: Spacing.xl)
      Image(systemName: "checkmark")
        .font(.system(size: 24, weight: .bold))
        .foregroundStyle(Palette.signalInk)
        .frame(width: 56, height: 56)
        .background(Palette.signal, in: Circle())
        .accessibilityHidden(true)
      Text(lang == .vi ? "Hết rồi!" : "You’re all caught up")
        .font(.headline(36, .bold, relativeTo: .largeTitle))
        .tracking(-1)
        .lineLimit(2)
        .minimumScaleFactor(0.7)
        .foregroundStyle(Palette.foreground)
        .padding(.top, Spacing.lg)
      Text(lang == .vi ? "Bạn đã đọc hết AI;DR hôm nay." : "That was today’s AI;DR.")
        .font(.inter(16, relativeTo: .body))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, Spacing.sm)
      freshness
      readDaysRow(today: today)
        .padding(.top, Spacing.xl)
      if readCount > 0 {
        BriefShowReadToggle(lang: lang, readCount: readCount, identifier: "brief-end-show-read")
          .padding(.top, Spacing.lg)
      }
      Spacer(minLength: Spacing.xl)
      HStack(spacing: Spacing.md) {
        if let date, let url = BriefDeck.shareURL(date: date, lang: lang) {
          ShareLink(item: url) {
            Label(lang == .vi ? "Chia sẻ bản tin" : "Share edition", systemImage: "square.and.arrow.up")
              .font(.inter(16, .semibold, relativeTo: .body))
              .foregroundStyle(Palette.signalInk)
              .padding(.horizontal, Spacing.xs)
          }
          .simultaneousGesture(TapGesture().onEnded { track(.share(.link)) })
          .aidrGlassButton(prominent: true)
          .tint(Palette.signal)
          .controlSize(.large)
          .accessibilityIdentifier("brief-share")
        }
        Button(action: onRestart) {
          Label(lang == .vi ? "Đọc lại" : "Read again", systemImage: "arrow.counterclockwise")
            .font(.inter(16, .medium, relativeTo: .body))
        }
        .aidrGlassButton()
        .controlSize(.large)
      }
      ContributeButton(
        lang: lang, title: lang == .vi ? "Gửi tin AI;DR còn thiếu" : "Send a story we missed",
        systemImage: "plus.bubble"
      )
      .padding(.top, Spacing.md)
      .accessibilityIdentifier("brief-end-contribute")
      if hasEarlier {
        HStack(spacing: Spacing.sm) {
          Image(systemName: "chevron.up")
          Text(lang == .vi ? "Vuốt lên để xem các ngày trước" : "Swipe up for earlier days")
        }
        .font(.inter(14, .medium, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
        .padding(.top, Spacing.lg)
      }
    }
    .padding(.horizontal, Spacing.xl)
    .padding(.top, insets.top + 28)
    .padding(.bottom, insets.bottom + Spacing.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("brief-end")
  }

  /// Updated 3m ago, or the shared offline line.
  @ViewBuilder private var freshness: some View {
    if offline {
      OfflineBanner(savedAt: updatedAt, lang: lang, identifier: "brief-end-offline")
        .padding(.top, Spacing.sm)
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
          .padding(.top, Spacing.sm)
      }
    }
  }

  /// "Read 3 of the last 7 days" with a dot for each day. Today counts: the
  /// reader is on its end page. A day not read is an empty dot, nothing more.
  private func readDaysRow(today: String) -> some View {
    var counted = readDays
    counted.recordFinished(on: today)
    let count = counted.count(endingOn: today)
    let title =
      lang == .vi ? "Đã đọc \(count) trong 7 ngày gần đây" : "Read \(count) of the last 7 days"
    return VStack(alignment: .leading, spacing: Spacing.md) {
      Text(title)
        .font(.inter(15, .medium, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
      HStack(spacing: 0) {
        ForEach(counted.week(endingOn: today), id: \.key) { day in
          VStack(spacing: Spacing.sm) {
            Circle()
              .fill(day.done ? Palette.signal : Color.clear)
              .overlay { Circle().stroke(day.done ? Palette.signal : Palette.border, lineWidth: 1) }
              .frame(width: 14, height: 14)
            Text(weekdayLabel(day.weekday))
              .font(.inter(11, day.key == today ? .semibold : .regular, relativeTo: .caption2))
              .foregroundStyle(day.key == today ? Palette.foreground : Palette.mutedForeground)
          }
          .frame(maxWidth: .infinity)
        }
      }
      .accessibilityHidden(true)
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(
      ReaderStyle.current.cardSurfaces ? Palette.card.opacity(0.7) : Color.clear,
      in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
    )
    .overlay {
      RoundedRectangle(cornerRadius: Radius.card, style: .continuous).strokeBorder(Palette.border, lineWidth: 0.5)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(title)
    .accessibilityIdentifier("brief-read-days")
  }

  private func weekdayLabel(_ weekday: Int) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.locale = Locale(identifier: lang == .vi ? "vi_VN" : "en_US")
    let symbols = calendar.veryShortStandaloneWeekdaySymbols
    return symbols.indices.contains(weekday - 1) ? symbols[weekday - 1] : ""
  }
}
