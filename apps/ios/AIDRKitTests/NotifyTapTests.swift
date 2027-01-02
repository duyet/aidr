import Testing
import UIKit

@testable import AIDR

/// Follows UIKit's rule for a stack of sheets: `dismiss` closes everything above the controller it
/// is sent to, and one with nothing above it passes the call down.
private final class StackedController: UIViewController {
  private var above: StackedController?
  private weak var below: StackedController?

  func show(_ controller: StackedController) {
    above = controller
    controller.below = self
  }

  override var presentedViewController: UIViewController? { above }

  override func dismiss(animated flag: Bool, completion: (() -> Void)? = nil) {
    if above == nil, let below { return below.dismiss(animated: flag, completion: completion) }
    above = nil
    completion?()
  }
}

@MainActor
struct NotifyTapTests {
  private func isCovered(_ root: StackedController) async -> Bool {
    await withCheckedContinuation { opened in
      RootHost.dismissPresented(over: root) { opened.resume(returning: root.presentedViewController != nil) }
    }
  }

  @Test func theStoryOpensWithNothingLeftOverIt() async {
    let root = StackedController()
    #expect(await !isCovered(root), "nothing is open: the story opens at once")

    let sources = StackedController()
    root.show(sources)
    #expect(await !isCovered(root))

    root.show(sources)
    let safari = StackedController()
    sources.show(safari)
    #expect(await !isCovered(root), "a source open over the sources sheet: both close")
  }
}
