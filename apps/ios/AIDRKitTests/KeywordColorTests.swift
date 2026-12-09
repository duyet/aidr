import AIDRKit
import Testing

struct KeywordColorTests {
  /// A reader learns "orange is Anthropic". The color must follow the word,
  /// not the story, the spelling or the screen it is shown on.
  @Test func aKeywordKeepsItsColorWhateverItsSpelling() {
    #expect(KeywordColor.color(for: "GPT-5") == KeywordColor.color(for: "gpt 5"))
    #expect(KeywordColor.color(for: " GPT_5 ") == KeywordColor.color(for: "GPT-5"))
    #expect(KeywordColor.color(for: "Zyphra") == KeywordColor.color(for: "zyphra"))
    #expect(KeywordColor.key("Hugging  Face") == "hugging face")
  }

  @Test func theColorDoesNotChangeBetweenCalls() {
    for word in ["Zyphra", "Cerebras", "Perplexity", "Ollama", "vLLM"] {
      #expect(KeywordColor.color(for: word) == KeywordColor.color(for: word))
      #expect(Topic.palette.contains(KeywordColor.color(for: word)), "\(word) left the palette")
    }
    // A hashed word lands where the topic palette puts the same tag: one hash for the whole app.
    #expect(KeywordColor.color(for: "Zyphra") == Topic.color(forTag: "zyphra"))
  }

  /// Rivals in one headline need different inks, or the colors say nothing.
  @Test func labsThatShareHeadlinesGetDifferentColors() {
    let labs = ["OpenAI", "Anthropic", "Google", "Meta", "Microsoft", "Nvidia", "DeepSeek", "Mistral"]
    let inks = Set(labs.map { KeywordColor.color(for: $0) })
    #expect(inks.count == labs.count)
    #expect(KeywordColor.color(for: "Claude") == KeywordColor.color(for: "Anthropic"))
    #expect(KeywordColor.pinned.values.allSatisfy { Topic.palette.indices.contains($0) })
  }

  /// Every ink has AA contrast (4.5:1) on the paper it is drawn on: light inks
  /// on white and cream, dark inks on the Feed's paper and on the brightest
  /// the Feed's picture wash can get.
  @Test func everyInkReadsOnItsPaper() {
    let white = 1.0
    let cream = Ambient.luminance(0xfa / 255.0, 0xf6 / 255.0, 0xec / 255.0)
    let paper = Ambient.luminance(Ambient.paper)
    let brightestWash = Ambient.luminance(Ambient.maxBrightness, Ambient.maxBrightness, Ambient.maxBrightness)
    for ink in Topic.palette {
      let light = luminance(hex: ink.light)
      let dark = luminance(hex: ink.dark)
      #expect(Ambient.contrast(light, white) >= 4.5, "\(ink.light) on white")
      #expect(Ambient.contrast(light, cream) >= 4.5, "\(ink.light) on cream")
      #expect(Ambient.contrast(dark, paper) >= 4.5, "\(ink.dark) on the paper")
      #expect(Ambient.contrast(dark, brightestWash) >= 4.5, "\(ink.dark) on the brightest wash")
    }
  }

  private func luminance(hex: String) -> Double {
    let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
    return Ambient.luminance(
      Double((value >> 16) & 255) / 255, Double((value >> 8) & 255) / 255, Double(value & 255) / 255)
  }
}
