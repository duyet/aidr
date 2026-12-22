import Foundation

public enum KeywordColor {
  public static func key(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
      .lowercased()
      .replacingOccurrences(of: "[\\s_-]+", with: " ", options: .regularExpression)
  }

  public static let pinned: [String: Int] = [
    "anthropic": 1, "claude": 1, "openai": 4, "gpt": 4, "google": 6, "gemini": 6, "deepmind": 6,
    "meta": 7, "llama": 7, "microsoft": 5, "nvidia": 3, "apple": 11, "amazon": 10, "deepseek": 8,
    "mistral": 2, "xai": 0, "grok": 0, "alibaba": 9, "qwen": 9,
  ]

  /// Every GPT keeps the GPT color, whatever its version. Port of `withoutVersion` in keyword-highlight.ts.
  public static func withoutVersion(_ text: String) -> String {
    let word = text.trimmingCharacters(in: .whitespacesAndNewlines)
    let name = word.replacingOccurrences(
      of: #"[\s_-]?[0-9]+(?:\.[0-9]+)*\p{L}?$"#, with: "", options: .regularExpression)
    return name.isEmpty ? word : name
  }

  public static func color(for text: String) -> TopicColor {
    let key = key(withoutVersion(text))
    if let slot = pinned[key] { return Topic.palette[slot] }
    return Topic.color(forTag: key)
  }
}
