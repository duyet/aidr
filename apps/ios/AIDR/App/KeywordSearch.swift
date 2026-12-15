import AIDRKit
import SwiftUI

struct KeywordRun: TextAttribute, Hashable {
  let text: String
}

struct KeywordFrame: Identifiable, Equatable, Sendable {
  let id: Int
  let text: String
  let rect: CGRect
}

@MainActor
@Observable
final class KeywordFrames {
  var items: [KeywordFrame] = []
}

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
  func reportKeywordFrames(to frames: KeywordFrames) -> some View {
    textRenderer(
      KeywordRunReporter { found in
        Task { @MainActor in
          if frames.items != found { frames.items = found }
        }
      })
  }

  func keywordSearchMenu(_ frames: KeywordFrames, lang: Lang) -> some View {
    modifier(KeywordSearchMenu(frames: frames, lang: lang))
  }
}

private struct KeywordSearchMenu: ViewModifier {
  let frames: KeywordFrames
  let lang: Lang
  @Environment(AppState.self) private var appState
  @Environment(\.storyOpener) private var opener

  func body(content: Content) -> some View {
    content.overlay(alignment: .topLeading) {
      ForEach(frames.items) { frame in
        let title = lang == .vi ? "Tìm \(frame.text)" : "Search \(frame.text)"
        Color.clear
          .frame(width: frame.rect.width, height: frame.rect.height)
          .contentShape(Rectangle())
          .contextMenu {
            Button {
              search(frame.text)
            } label: {
              Label(title, systemImage: "magnifyingglass")
            }
            .accessibilityIdentifier("keyword-search-action")
          }
          .offset(x: frame.rect.minX, y: frame.rect.minY)
          .accessibilityElement()
          .accessibilityLabel(title)
          .accessibilityAddTraits(.isButton)
          .accessibilityAction { search(frame.text) }
          .accessibilityIdentifier("brief-keyword-\(frame.id)")
      }
    }
  }

  private func search(_ query: String) {
    if let opener {
      opener.open(.search(query: query))
    } else {
      appState.searchRequest = SearchRequest(query: query)
    }
  }
}
