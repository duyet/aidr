import Foundation

/// An anonymous usage event. Every name and every param value is a fixed
/// literal: no free text, no URL, no title, no story id. The server keeps only
/// the names and values in `AnalyticsVocabulary` and drops the rest, so an
/// event added here and not there never reaches PostHog.
public struct AnalyticsEvent: Equatable, Sendable {
  public let name: String
  public let params: [String: String]

  public enum Launch: String, CaseIterable, Sendable { case cold, warm }
  public enum Surface: String, CaseIterable, Sendable { case feed, today, weeks, calendar, notification, search }
  public enum ShareKind: String, CaseIterable, Sendable { case link, image, text }
  public enum LikeDirection: String, CaseIterable, Sendable { case up, down, clear }
  public enum NotifyKind: String, CaseIterable, Sendable { case daily, instant, trending, weekly }
  public enum SignInStep: String, CaseIterable, Sendable { case start, done }

  public static func appOpen(_ launch: Launch) -> Self { .init(name: "app_open", params: ["surface": launch.rawValue]) }
  public static func storyOpen(_ surface: Surface) -> Self { .init(name: "story_open", params: ["surface": surface.rawValue]) }
  public static let readOriginal = Self(name: "read_original", params: [:])
  public static let openAidrPage = Self(name: "open_aidr_page", params: [:])
  public static func share(_ kind: ShareKind) -> Self { .init(name: "share", params: ["kind": kind.rawValue]) }
  public static func like(_ direction: LikeDirection) -> Self { .init(name: "like", params: ["dir": direction.rawValue]) }
  public static func languageSwitch(to lang: Lang) -> Self { .init(name: "language_switch", params: ["to": lang.rawValue]) }
  public static func notifyToggle(_ kind: NotifyKind, on: Bool) -> Self {
    .init(name: "notify_toggle", params: ["kind": kind.rawValue, "on": on ? "on" : "off"])
  }
  public static func signIn(_ step: SignInStep) -> Self { .init(name: "signin", params: ["step": step.rawValue]) }
}

/// What the Worker accepts, as plain literals, one event per line. The web
/// test `ios-events.test.ts` reads this file and fails when the list differs
/// from `IOS_EVENTS` in `apps/web/src/lib/analytics/events.ts`, so keep the
/// one-line shape.
public enum AnalyticsVocabulary {
  public static let events: [String: [String: [String]]] = [
    "app_open": ["surface": ["cold", "warm"]],
    "story_open": ["surface": ["feed", "today", "weeks", "calendar", "notification", "search"]],
    "read_original": [:],
    "open_aidr_page": [:],
    "share": ["kind": ["link", "image", "text"]],
    "like": ["dir": ["up", "down", "clear"]],
    "language_switch": ["to": ["en", "vi"]],
    "notify_toggle": ["kind": ["daily", "instant", "trending", "weekly"], "on": ["on", "off"]],
    "signin": ["step": ["start", "done"]],
  ]
}
