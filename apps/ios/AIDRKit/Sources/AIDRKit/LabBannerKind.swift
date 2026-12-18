import Foundation

/// Which banner a lab gets. Matched from the organization name the listings send.
/// A lab we do not know stays neutral, so a new name does not borrow another lab's banner.
public enum LabBannerKind: String, Sendable, Equatable {
  case openai, anthropic, google, meta, xai, deepseek, qwen, mistral
  case moonshot, zai, minimax, bytedance, cohere, stability, neutral

  public static func resolve(org: String) -> LabBannerKind {
    let name = org.lowercased().filter { $0.isLetter || $0.isNumber }
    let rules: [(String, LabBannerKind)] = [
      ("openai", .openai),
      ("anthropic", .anthropic),
      ("claude", .anthropic),
      ("deepmind", .google),
      ("google", .google),
      ("gemini", .google),
      ("meta", .meta),
      ("llama", .meta),
      ("xai", .xai),
      ("grok", .xai),
      ("deepseek", .deepseek),
      ("qwen", .qwen),
      ("alibaba", .qwen),
      ("mistral", .mistral),
      ("moonshot", .moonshot),
      ("kimi", .moonshot),
      ("zhipu", .zai),
      ("zai", .zai),
      ("minimax", .minimax),
      ("bytedance", .bytedance),
      ("doubao", .bytedance),
      ("seed", .bytedance),
      ("cohere", .cohere),
      ("stability", .stability),
    ]
    for (needle, kind) in rules where name.contains(needle) {
      return kind
    }
    return .neutral
  }
}
