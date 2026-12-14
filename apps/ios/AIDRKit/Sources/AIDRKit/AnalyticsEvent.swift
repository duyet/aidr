import Foundation

public struct AnalyticsEvent: Equatable, Sendable {
  public let name: String
  public let params: [String: String]

  public enum Launch: String, CaseIterable, Sendable { case cold, warm }
  public enum Surface: String, CaseIterable, Sendable { case feed, today, weeks, calendar, notification, search }
  public enum ShareKind: String, CaseIterable, Sendable { case link, image, text }
  public enum LikeDirection: String, CaseIterable, Sendable { case up, down, clear }
  public enum NotifyKind: String, CaseIterable, Sendable { case daily, instant, trending, weekly, paper, models }
  public enum InterviewStep: String, CaseIterable, Sendable { case start, done, skip }
  public enum Timeline: String, CaseIterable, Sendable { case news, papers, models }
  public enum SignInStep: String, CaseIterable, Sendable { case start, done }
  public enum ExplainKind: String, CaseIterable, Sendable { case simple, why, terms }
  public enum ExplainProvenance: String, CaseIterable, Sendable { case prepared, onDevice = "on_device" }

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
  public static func timelineSwitch(to timeline: Timeline) -> Self { .init(name: "timeline_switch", params: ["to": timeline.rawValue]) }
  public static func interview(_ step: InterviewStep) -> Self { .init(name: "interview", params: ["step": step.rawValue]) }
  public static func tasteSignal(_ signal: TasteSignal) -> Self { .init(name: "taste_signal", params: ["kind": signal.rawValue]) }
  public static func signIn(_ step: SignInStep) -> Self { .init(name: "signin", params: ["step": step.rawValue]) }
  public static func explainFeedback(_ kind: ExplainKind, _ provenance: ExplainProvenance, helpful: Bool) -> Self {
    .init(name: "explain_feedback", params: ["kind": kind.rawValue, "provenance": provenance.rawValue, "helpful": helpful ? "yes" : "no"])
  }
}

public enum AnalyticsVocabulary {
  public static let events: [String: [String: [String]]] = [
    "app_open": ["surface": ["cold", "warm"]],
    "story_open": ["surface": ["feed", "today", "weeks", "calendar", "notification", "search"]],
    "read_original": [:],
    "open_aidr_page": [:],
    "share": ["kind": ["link", "image", "text"]],
    "like": ["dir": ["up", "down", "clear"]],
    "language_switch": ["to": ["en", "vi"]],
    "notify_toggle": ["kind": ["daily", "instant", "trending", "weekly", "paper", "models"], "on": ["on", "off"]],
    "timeline_switch": ["to": ["news", "papers", "models"]],
    "interview": ["step": ["start", "done", "skip"]],
    "taste_signal": ["kind": ["like", "unlike", "hide", "unhide", "less", "open", "read"]],
    "signin": ["step": ["start", "done"]],
    "explain_feedback": ["kind": ["simple", "why", "terms"], "provenance": ["prepared", "on_device"], "helpful": ["yes", "no"]],
  ]
}
