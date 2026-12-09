import AIDRKit
import SwiftUI

/// Marks the run of a highlighted keyword inside a Text, so the text's layout
/// can say where the run landed (KeywordRunReporter).
struct KeywordRun: TextAttribute, Hashable {
  /// The keyword as the reader sees it.
  let text: String
}

/// Where one highlighted keyword sits inside its text, in the text's own
/// coordinates. A keyword that wraps onto two lines has two frames.
struct KeywordFrame: Identifiable, Equatable, Sendable {
  let id: Int
  let text: String
  let rect: CGRect
}

/// The frames of the last layout of one text.
@MainActor
@Observable
final class KeywordFrames {
  var items: [KeywordFrame] = []
}

/// Draws the text as it is and reports where each keyword run is. Drawing
/// does not change the text, so line breaks, scaling and selection are the
/// system's own.
struct KeywordRunReporter: TextRenderer {
  let report: @Sendable ([KeywordFrame]) -> Void

  func draw(layout: Text.Layout, in context: inout GraphicsContext) {
    var found: [KeywordFrame] = []
    for line in layout {
      for run in line {
        if let keyword = run[KeywordRun.self] {
          found.append(KeywordFrame(id: found.count, text: keyword.text, rect: run.typographicBounds.rect))
        }
      }
      context.draw(line)
    }
    report(found)
  }
}

extension View {
  /// Reports the frames of the `KeywordRun`s in this text to `frames`.
  func reportKeywordFrames(to frames: KeywordFrames) -> some View {
    textRenderer(
      KeywordRunReporter { found in
        Task { @MainActor in
          if frames.items != found { frames.items = found }
        }
      })
  }

  /// A long press on a highlighted keyword offers "Search <keyword>". The menu
  /// sits on a clear box over the keyword only, so a long press anywhere else
  /// in the text still opens the story peek, and the text itself is untouched.
  func keywordSearchMenu(_ frames: KeywordFrames, lang: Lang) -> some View {
    modifier(KeywordSearchMenu(frames: frames, lang: lang))
  }
}

private struct KeywordSearchMenu: ViewModifier {
  let frames: KeywordFrames
  let lang: Lang
  @Environment(AppState.self) private var appState

  func body(content: Content) -> some View {
    content.overlay(alignment: .topLeading) {
      ForEach(frames.items) { frame in
        let title = lang == .vi ? "Tìm \(frame.text)" : "Search \(frame.text)"
        Color.clear
          .frame(width: frame.rect.width, height: frame.rect.height)
          .contentShape(Rectangle())
          .contextMenu {
            Button {
              appState.searchRequest = SearchRequest(query: frame.text)
            } label: {
              Label(title, systemImage: "magnifyingglass")
            }
            .accessibilityIdentifier("keyword-search-action")
          }
          .offset(x: frame.rect.minX, y: frame.rect.minY)
          .accessibilityElement()
          .accessibilityLabel(title)
          .accessibilityAddTraits(.isButton)
          .accessibilityAction { appState.searchRequest = SearchRequest(query: frame.text) }
          .accessibilityIdentifier("brief-keyword-\(frame.id)")
      }
    }
  }
}
