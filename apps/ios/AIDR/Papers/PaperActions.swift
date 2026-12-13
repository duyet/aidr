import AIDRKit
import SwiftUI

/// The buttons under a paper's title. An arXiv paper opens in the in-app PDF
/// reader, with its abstract page in the browser beside it. Any other paper
/// has no PDF address we can know, so its one button opens its own page.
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
  @Environment(\.openURL) private var openURL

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
    FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.xs) {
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
            openURL(paperURL)
          } label: {
            Label(lang.pick("Trang tóm tắt", "Abstract page"), systemImage: "arrow.up.right")
          }
          .buttonStyle(QuietButtonStyle())
          .accessibilityHint(lang.pick("Mở trong trình duyệt", "Opens in the browser"))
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
