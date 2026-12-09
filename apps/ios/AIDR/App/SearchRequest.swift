import Foundation

/// "Search for this" from anywhere: a hashtag chip asks for "#anthropic". Each
/// request has its own id, so the same text asked twice is still a change.
struct SearchRequest: Equatable {
  let id = UUID()
  let query: String
}
