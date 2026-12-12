import SafariServices
import SwiftUI

struct StoryLink: Identifiable {
  let url: URL
  var id: URL { url }
}

struct StorySafariView: UIViewControllerRepresentable {
  let url: URL

  func makeUIViewController(context: Context) -> SFSafariViewController {
    SFSafariViewController(url: url)
  }

  func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
