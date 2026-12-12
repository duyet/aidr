import AIDRKit
import Foundation
import Observation

@MainActor
@Observable
final class ReadingMarks {
  static let shared = ReadingMarks()

  private(set) var read: ReadState
  private(set) var likes: StoryLikes
  private(set) var showRead: Bool

  private let readStore: ReadStateStore
  private let likesStore: StoryLikesStore

  init(defaults: UserDefaults = .standard) {
    readStore = ReadStateStore(defaults: defaults)
    likesStore = StoryLikesStore(defaults: defaults)
    #if DEBUG
    if defaults.bool(forKey: ReadStateStore.resetKey) {
      readStore.clear()
      likesStore.clear()
    }
    #endif
    read = readStore.load()
    likes = likesStore.load()
    showRead = readStore.showRead
  }

  func isRead(_ id: String) -> Bool { read.contains(id) }

  func markRead(_ id: String, now: Date = .now) {
    guard !read.contains(id) else { return }
    var next = read
    next.record(id, at: now)
    next.prune(now: now)
    read = next
    readStore.save(next, now: now)
  }

  func setShowRead(_ on: Bool) {
    guard on != showRead else { return }
    showRead = on
    readStore.showRead = on
  }

  func isLiked(_ id: String) -> Bool { likes.contains(id) }

  @discardableResult
  func toggleLike(_ id: String, now: Date = .now) -> Bool {
    var next = likes
    let liked = next.toggle(id, at: now)
    likes = next
    likesStore.save(next)
    return liked
  }
}
