import Foundation

struct SearchRequest: Equatable {
  let id = UUID()
  let query: String
}
