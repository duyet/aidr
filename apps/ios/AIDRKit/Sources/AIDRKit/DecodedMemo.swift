import Foundation
import os

/// Decoded cache bodies by file, with what the cache knows about them.
///
/// SwiftUI builds a screen's store again whenever the view struct is re-created
/// (a scene-phase change, a pager swipe) and throws the new one away. The feed
/// is 0.8 MB of JSON, so a store built again reads it from here, not from disk.
/// `ContentCache` forgets a file whenever its bytes change, and moves only the
/// check time on a 304. Code that writes cache files must go through
/// `ContentCache`, or readers keep the old value until the next launch.
final class DecodedMemo: @unchecked Sendable {
  static let shared = DecodedMemo()
  /// The feed plus a pager's worth of stories.
  static let capacity = 48

  /// What a reader saw before it read the file. A store with a token that is
  /// no longer current is dropped: a write replaced the bytes meanwhile.
  struct Token: Equatable, Sendable {
    fileprivate var file: Int
    fileprivate var epoch: Int
  }

  private struct Entry: Sendable {
    var value: any Sendable
    var meta: ContentMeta
  }

  private struct State: Sendable {
    var entries: [URL: Entry] = [:]
    /// Oldest first.
    var order: [URL] = []
    var generations: [URL: Int] = [:]
    /// Bumped by a clear, which forgets files it cannot list one by one.
    var epoch = 0
    var decodes: [URL: Int] = [:]
  }

  private let state = OSAllocatedUnfairLock(initialState: State())

  func token(_ url: URL) -> Token {
    state.withLock { Token(file: $0.generations[url, default: 0], epoch: $0.epoch) }
  }

  /// A hit counts as use, so the feed every screen reads is the last to go.
  func loaded<Value: Sendable>(_ url: URL, as type: Value.Type = Value.self) -> Loaded<Value>? {
    state.withLock { state -> Loaded<Value>? in
      guard let entry = state.entries[url], let value = entry.value as? Value else { return nil }
      if state.order.last != url {
        state.order.removeAll { $0 == url }
        state.order.append(url)
      }
      return Loaded(value: value, meta: entry.meta)
    }
  }

  func store<Value: Sendable>(_ loaded: Loaded<Value>, _ url: URL, token: Token) {
    let entry = Entry(value: loaded.value, meta: loaded.meta)
    state.withLock { state in
      guard Token(file: state.generations[url, default: 0], epoch: state.epoch) == token else { return }
      state.entries[url] = entry
      state.order.removeAll { $0 == url }
      state.order.append(url)
      while state.order.count > DecodedMemo.capacity {
        state.entries[state.order.removeFirst()] = nil
      }
    }
  }

  /// The server confirmed the bytes: only the check time moves.
  func validated(_ url: URL, at date: Date) {
    state.withLock { state in
      guard var entry = state.entries[url], entry.meta.validatedAt < date else { return }
      entry.meta.validatedAt = date
      state.entries[url] = entry
    }
  }

  func forget(_ url: URL) {
    state.withLock { state in
      state.generations[url, default: 0] += 1
      state.entries[url] = nil
      state.order.removeAll { $0 == url }
    }
  }

  func forgetAll(under directory: URL) {
    let folder = directory.standardizedFileURL.path(percentEncoded: false)
    state.withLock { state in
      state.epoch += 1
      let gone = Set(state.entries.keys.filter { $0.standardizedFileURL.path(percentEncoded: false).hasPrefix(folder) })
      for url in gone { state.entries[url] = nil }
      state.order.removeAll { gone.contains($0) }
    }
  }

  /// Every decode of a cached or fetched body goes through here, counted per
  /// file, so a test can tell a decode from a read of memory.
  func decode<Value: Decodable>(_ type: Value.Type, from data: Data, for url: URL) throws -> Value {
    state.withLock { $0.decodes[url, default: 0] += 1 }
    return try APIClient.decode(type, from: data)
  }

  func decodes(_ url: URL) -> Int {
    state.withLock { $0.decodes[url, default: 0] }
  }
}
