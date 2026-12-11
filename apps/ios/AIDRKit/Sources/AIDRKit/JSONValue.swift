import Foundation

/// Any JSON value. The account sync keeps each preference as one, so a field
/// written by a newer build survives a round trip through this one.
public enum JSONValue: Codable, Hashable, Sendable {
  case null
  case bool(Bool)
  case int(Int)
  case double(Double)
  case string(String)
  case array([JSONValue])
  case object([String: JSONValue])

  public init(from decoder: Decoder) throws {
    let container = try decoder.singleValueContainer()
    if container.decodeNil() {
      self = .null
    } else if let value = try? container.decode(Bool.self) {
      self = .bool(value)
    } else if let value = try? container.decode(Int.self) {
      self = .int(value)
    } else if let value = try? container.decode(Double.self) {
      self = .double(value)
    } else if let value = try? container.decode(String.self) {
      self = .string(value)
    } else if let value = try? container.decode([JSONValue].self) {
      self = .array(value)
    } else {
      self = .object(try container.decode([String: JSONValue].self))
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    switch self {
    case .null: try container.encodeNil()
    case .bool(let value): try container.encode(value)
    case .int(let value): try container.encode(value)
    case .double(let value): try container.encode(value)
    case .string(let value): try container.encode(value)
    case .array(let value): try container.encode(value)
    case .object(let value): try container.encode(value)
    }
  }

  /// The same value with every array of strings sorted. A Swift `Set` encodes
  /// in a different order in each process, so two equal sets of topics only
  /// compare equal this way. A reorder of a list of strings is not a change.
  public var canonical: JSONValue {
    switch self {
    case .array(let items):
      let mapped = items.map(\.canonical)
      let strings = mapped.compactMap { value -> String? in
        if case .string(let text) = value { return text }
        return nil
      }
      return strings.count == mapped.count ? .array(strings.sorted().map(JSONValue.string)) : .array(mapped)
    case .object(let fields):
      return .object(fields.mapValues(\.canonical))
    default:
      return self
    }
  }

  /// Equal as a preference: see `canonical`.
  public func sameValue(as other: JSONValue) -> Bool { canonical == other.canonical }
}
