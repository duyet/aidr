import Foundation
import os

final class DecodedMemo: @unchecked Sendable {
  static let shared = DecodedMemo()
  static let capacity = 48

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
    var order: [URL] = []
    var generations: [URL: Int] = [:]
    var epoch = 0
    var decodes: [URL: Int] = [:]
  }

  private let state = OSAllocatedUnfairLock(initialState: State())

  func token(_ url: URL) -> Token {
    state.withLock { Token(file: $0.generations[url, default: 0], epoch: $0.epoch) }
  }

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

  func decode<Value: Decodable>(_ type: Value.Type, from data: Data, for url: URL) throws -> Value {
    state.withLock { $0.decodes[url, default: 0] += 1 }
    return try APIClient.decode(type, from: data)
  }

  func decodes(_ url: URL) -> Int {
    state.withLock { $0.decodes[url, default: 0] }
  }
}
