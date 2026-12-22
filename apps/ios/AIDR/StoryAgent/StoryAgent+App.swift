import AIDRKit
import ClerkKit
import Observation

@MainActor
enum StoryAgent {
  static let remote = StoryAgentClient.live(token: { try await Clerk.shared.auth.getToken() })
  static let availability = StoryAgentAvailability(remote: remote)
  static let stored = StoryAgentStored()
}

/// The account that has something stored on the server, from any device.
@MainActor
@Observable
final class StoryAgentStored {
  private(set) var user: String?

  func check(_ user: String?) async {
    guard let user, user != self.user else { return }
    if let overview = try? await StoryAgent.remote.overview(), !overview.isEmpty { self.user = user }
  }
}

enum StoryAgentCopy {
  static func title(_ lang: Lang) -> String { lang.pick("Hỏi về tin này", "Ask about this story") }

  static func error(_ error: StoryAgentError, limit: Int?, reset: String, lang: Lang) -> String {
    switch error {
    case .readerLimit:
      limitReached(limit, reset: reset, lang: lang)
    case .dailyLimit:
      lang.pick(
        "Hôm nay đã có quá nhiều câu hỏi từ mọi người. Thử lại sau \(reset).",
        "Too many questions from everyone today. Try again after \(reset).")
    case .busy:
      lang.pick("Câu trước vẫn đang được trả lời. Đợi một chút rồi thử lại.", "Your last question is still being answered. Try again in a moment.")
    case .signedOut:
      lang.pick("Hãy đăng nhập lại trong Cài đặt, Tài khoản.", "Sign in again in Settings, Account.")
    case .disabled:
      lang.pick("Tính năng này đang tắt.", "This is switched off right now.")
    case .storyGone:
      lang.pick("Tin này không còn nữa.", "This story is no longer available.")
    case .interrupted, .failed:
      lang.pick("Chưa trả lời được. Kiểm tra mạng rồi thử lại.", "Couldn't get an answer. Check your connection and try again.")
    }
  }

  static func limitReached(_ limit: Int?, reset: String, lang: Lang) -> String {
    guard let limit else {
      return lang.pick("Bạn đã dùng hết câu hỏi hôm nay. Thử lại sau \(reset).", "You have used today's questions. Ask again after \(reset).")
    }
    return lang.pick(
      "Bạn đã dùng hết \(limit) câu hỏi hôm nay. Thử lại sau \(reset).",
      "You have used all \(limit) of today's questions. Ask again after \(reset).")
  }

  static func remaining(_ count: Int, lang: Lang) -> String {
    lang.pick("Còn \(count) câu hỏi hôm nay", count == 1 ? "1 question left today" : "\(count) questions left today")
  }

  static func starters(_ lang: Lang) -> [String] {
    lang == .vi
      ? ["Tin này có gì mới?", "Vì sao tin này quan trọng?", "Trước đó đã có chuyện gì?"]
      : ["What is new here?", "Why does this matter?", "What happened before this?"]
  }
}
