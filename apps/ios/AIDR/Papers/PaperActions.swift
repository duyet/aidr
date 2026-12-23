import AIDRKit
import SwiftUI

/// The buttons under a paper's title. An arXiv paper opens in the in-app PDF
/// reader, with Abstract beside it (that English word in every language). Any
/// other paper has no PDF address we can know, so its one button opens its page.
/// One row that swipes sideways, and every button stays inside the app.
struct PaperActions<Extra: View>: View {
  let paperURL: URL?
  let pdfURL: URL?
  let lang: Lang
  /// "paper" or "paper-listing": the prefix of the buttons' identifiers.
  let identifier: String
  let didRead: () -> Void
  let openReader: (URL) -> Void
  let openWeb: (URL) -> Void
  let extra: Extra

  init(
    paperURL: URL?, pdfURL: URL?, lang: Lang, identifier: String, didRead: @escaping () -> Void,
    openReader: @escaping (URL) -> Void, openWeb: @escaping (URL) -> Void, @ViewBuilder extra: () -> Extra
  ) {
    self.paperURL = paperURL
    self.pdfURL = pdfURL
    self.lang = lang
    self.identifier = identifier
    self.didRead = didRead
    self.openReader = openReader
    self.openWeb = openWeb
    self.extra = extra()
  }

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: Spacing.sm) { buttons }
    }
    .scrollClipDisabled()
    .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
  }

  @ViewBuilder private var buttons: some View {
    if let pdfURL {
      Button {
        didRead()
        openReader(pdfURL)
      } label: {
        Label(lang.pick("Đọc paper", "Read the paper"), systemImage: "doc.text")
      }
      .buttonStyle(QuietButtonStyle())
      .accessibilityIdentifier("\(identifier)-open")
      if let paperURL {
        Button {
          didRead()
          openWeb(paperURL)
        } label: {
          Label("Abstract", systemImage: "text.alignleft")
        }
        .buttonStyle(QuietButtonStyle())
        .accessibilityIdentifier("\(identifier)-abstract")
      }
    } else if let paperURL {
      Button {
        didRead()
        openWeb(paperURL)
      } label: {
        Label(lang.pick("Đọc paper", "Read the paper"), systemImage: "arrow.up.right")
      }
      .buttonStyle(QuietButtonStyle())
      .accessibilityIdentifier("\(identifier)-open")
    }
    extra
  }
}

extension PaperActions where Extra == EmptyView {
  init(
    paperURL: URL?, pdfURL: URL?, lang: Lang, identifier: String, didRead: @escaping () -> Void,
    openReader: @escaping (URL) -> Void, openWeb: @escaping (URL) -> Void
  ) {
    self.init(
      paperURL: paperURL, pdfURL: pdfURL, lang: lang, identifier: identifier, didRead: didRead,
      openReader: openReader, openWeb: openWeb
    ) { EmptyView() }
  }
}
