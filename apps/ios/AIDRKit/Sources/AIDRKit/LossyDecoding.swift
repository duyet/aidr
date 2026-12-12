import Foundation
import os

private struct Skip: Decodable {}

extension KeyedDecodingContainer {
  func decodeLossy<T: Decodable>(_ type: T.Type, forKey key: Key) throws -> [T] {
    guard contains(key), try !decodeNil(forKey: key) else { return [] }
    var list = try nestedUnkeyedContainer(forKey: key)
    var out: [T] = []
    while !list.isAtEnd {
      do {
        out.append(try list.decode(T.self))
      } catch {
        Logger(subsystem: "oneni.aidr.app", category: "decode")
          .error("dropped \(String(describing: T.self), privacy: .public) at \(key.stringValue, privacy: .public): \(String(describing: error), privacy: .public)")
        _ = try? list.decode(Skip.self)  // moves past the bad element
      }
    }
    return out
  }
}
