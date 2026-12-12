import Observation

@MainActor
@Observable
public final class NotifyInbox {
  public static let shared = NotifyInbox()

  public var storyID: String?

  public init() {}

  public func open(_ id: String) { storyID = id }
}
