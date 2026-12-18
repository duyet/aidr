import AIDRKit
import SwiftUI
import WebKit

struct StoryLink: Identifiable {
  let url: URL
  var id: URL { url }
}

/// An in-app web page with the app's own toolbar.
///
/// SFSafariViewController brings its own chrome - on iOS 26 a floating "✓ Done"
/// pill that no app can restyle - so a link opens here instead: Done sits at the
/// top right, and the page keeps the app's look.
struct StorySafariView: View {
  let url: URL
  @Environment(\.dismiss) private var dismiss
  @State private var title = ""
  @State private var loading = true

  var body: some View {
    NavigationStack {
      StoryWebPage(url: url, title: $title, loading: $loading)
        .ignoresSafeArea(edges: .bottom)
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button("Done") { dismiss() }
              .accessibilityIdentifier("web-done")
          }
        }
        .overlay(alignment: .top) {
          if loading {
            ProgressView()
              .padding(.top, Spacing.sm)
              .accessibilityIdentifier("web-loading")
          }
        }
    }
  }
}

private struct StoryWebPage: UIViewRepresentable {
  let url: URL
  @Binding var title: String
  @Binding var loading: Bool

  func makeCoordinator() -> Coordinator { Coordinator(self) }

  func makeUIView(context: Context) -> WKWebView {
    let view = WKWebView()
    view.navigationDelegate = context.coordinator
    view.allowsBackForwardNavigationGestures = true
    view.load(URLRequest(url: url))
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {}

  final class Coordinator: NSObject, WKNavigationDelegate {
    private let page: StoryWebPage

    init(_ page: StoryWebPage) {
      self.page = page
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
      MainActor.assumeIsolated {
        page.title = webView.title ?? ""
        page.loading = false
      }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
      MainActor.assumeIsolated { page.loading = false }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
      MainActor.assumeIsolated { page.loading = false }
    }
  }
}
