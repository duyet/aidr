#if DEBUG
import SwiftUI

/// UI tests can't drag a Split View divider. `-aidr.ui.pane 375` draws the app in a
/// pane that wide, with the size class iPadOS gives a pane of that width.
struct SplitPane<Content: View>: View {
  @ViewBuilder var content: () -> Content

  private let width = UserDefaults.standard.double(forKey: "aidr.ui.pane")

  var body: some View {
    if width > 0 {
      Pane(content: content(), widthClass: width < 600 ? .compact : .regular)
        .frame(width: width)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.gray)
        .ignoresSafeArea()
    } else {
      content()
    }
  }
}

private struct Pane<Content: View>: UIViewControllerRepresentable {
  let content: Content
  let widthClass: UIUserInterfaceSizeClass

  func makeUIViewController(context: Context) -> UIHostingController<Content> {
    let controller = UIHostingController(rootView: content)
    controller.traitOverrides.horizontalSizeClass = widthClass
    return controller
  }

  func updateUIViewController(_ controller: UIHostingController<Content>, context: Context) {
    controller.rootView = content
  }
}
#endif
