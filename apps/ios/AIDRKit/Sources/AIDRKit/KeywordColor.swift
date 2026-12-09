import Foundation

/// One color per highlighted keyword, the same on every screen. The color
/// comes from the words alone (hashed into the topic palette, whose inks pass
/// AA on light and dark paper), never from the story or the place, so
/// "OpenAI" is the same hue on Feed, Today and the story.
public enum KeywordColor {
  /// "GPT-5", "gpt 5" and " GPT_5 " are one keyword.
  public static func key(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
      .lowercased()
      .replacingOccurrences(of: "[\\s_-]+", with: " ", options: .regularExpression)
  }

  /// The labs and products that sit next to each other in a headline, kept on
  /// different hues: a hash alone put OpenAI and Anthropic on the same one.
  /// Slots index `Topic.palette`. Claude shares its maker's hue.
  public static let pinned: [String: Int] = [
    "anthropic": 1, "claude": 1, "openai": 4, "gpt": 4, "google": 6, "gemini": 6, "deepmind": 6,
    "meta": 7, "llama": 7, "microsoft": 5, "nvidia": 3, "apple": 11, "amazon": 10, "deepseek": 8,
    "mistral": 2, "xai": 0, "grok": 0, "alibaba": 9, "qwen": 9,
  ]

  /// Everything else is hashed into the palette, so the same word has the
  /// same color on every launch, every device and every screen.
  public static func color(for text: String) -> TopicColor {
    let key = key(text)
    if let slot = pinned[key] { return Topic.palette[slot] }
    return Topic.color(forTag: key)
  }
}
