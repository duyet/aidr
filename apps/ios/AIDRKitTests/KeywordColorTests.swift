import AIDRKit
import Testing

struct KeywordColorTests {
  @Test func aKeywordKeepsItsColorWhateverItsSpelling() {
    #expect(KeywordColor.color(for: "GPT-5") == KeywordColor.color(for: "gpt 5"))
    #expect(KeywordColor.color(for: " GPT_5 ") == KeywordColor.color(for: "GPT-5"))
    #expect(KeywordColor.color(for: "Zyphra") == KeywordColor.color(for: "zyphra"))
    #expect(KeywordColor.key("Hugging  Face") == "hugging face")
  }

  @Test func everyVersionKeepsTheColorOfItsFamily() {
    #expect(KeywordColor.color(for: "GPT-5.6") == KeywordColor.color(for: "GPT"))
    #expect(KeywordColor.color(for: "Qwen3.5") == KeywordColor.color(for: "Qwen"))
    #expect(KeywordColor.withoutVersion("Claude Opus 5") == "Claude Opus")
    #expect(KeywordColor.withoutVersion("OpenAI") == "OpenAI")
  }

  @Test func theColorDoesNotChangeBetweenCalls() {
    for word in ["Zyphra", "Cerebras", "Perplexity", "Ollama", "vLLM"] {
      #expect(KeywordColor.color(for: word) == KeywordColor.color(for: word))
      #expect(Topic.palette.contains(KeywordColor.color(for: word)), "\(word) left the palette")
    }
    #expect(KeywordColor.color(for: "Zyphra") == Topic.color(forTag: "zyphra"))
  }

  @Test func labsThatShareHeadlinesGetDifferentColors() {
    let labs = ["OpenAI", "Anthropic", "Google", "Meta", "Microsoft", "Nvidia", "DeepSeek", "Mistral"]
    let inks = Set(labs.map { KeywordColor.color(for: $0) })
    #expect(inks.count == labs.count)
    #expect(KeywordColor.color(for: "Claude") == KeywordColor.color(for: "Anthropic"))
    #expect(KeywordColor.pinned.values.allSatisfy { Topic.palette.indices.contains($0) })
  }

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
