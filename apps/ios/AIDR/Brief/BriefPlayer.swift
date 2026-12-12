import SwiftUI
import WebKit

@MainActor
@Observable
final class BriefPlayer {
  enum State: String {
    case idle
    case loading
    case playing
    case paused
    case failed
  }

  private(set) var state: State = .idle
  private(set) var muted = true

  static let startTimeout: Duration = .seconds(12)

  @ObservationIgnored fileprivate weak var web: WKWebView?
  @ObservationIgnored private var timeout: Task<Void, Never>?

  func mounted(_ isMounted: Bool) {
    timeout?.cancel()
    muted = true
    guard isMounted else {
      state = .idle
      return
    }
    state = .loading
    timeout = Task { [weak self] in
      try? await Task.sleep(for: Self.startTimeout)
      guard !Task.isCancelled, self?.state == .loading else { return }
      self?.state = .failed
    }
  }

  func toggleMute() {
    guard state == .playing || state == .paused else { return }
    muted.toggle()
    run(muted ? "ctl.mute()" : "ctl.unmute()")
  }

  func receive(_ body: Any) {
    guard let message = body as? [String: Any], let type = message["type"] as? String else { return }
    switch type {
    case "state":
      switch message["value"] as? Int {
      case 1:
        timeout?.cancel()
        state = .playing
      case 2 where state == .playing:
        state = .paused
      default: break
      }
    case "error":
      timeout?.cancel()
      state = .failed
    default: break
    }
  }

  private func run(_ script: String) {
    web?.evaluateJavaScript(script, completionHandler: nil)
  }
}

struct BriefYouTubePlayer: UIViewRepresentable {
  let html: String
  let player: BriefPlayer

  func makeCoordinator() -> Coordinator { Coordinator(player) }

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()
    configuration.allowsInlineMediaPlayback = true
    configuration.mediaTypesRequiringUserActionForPlayback = []
    configuration.userContentController.add(context.coordinator, name: "player")
    let view = WKWebView(frame: .zero, configuration: configuration)
    view.isOpaque = false
    view.backgroundColor = .black
    view.scrollView.backgroundColor = .black
    view.scrollView.isScrollEnabled = false
    view.isUserInteractionEnabled = false
    player.attach(view)
    view.loadHTMLString(html, baseURL: URL(string: "https://aidr.today"))
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {}

  static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
    view.configuration.userContentController.removeScriptMessageHandler(forName: "player")
    view.stopLoading()
  }

  @MainActor
  final class Coordinator: NSObject, WKScriptMessageHandler {
    let player: BriefPlayer

    init(_ player: BriefPlayer) { self.player = player }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      player.receive(message.body)
    }
  }
}

extension BriefPlayer {
  fileprivate func attach(_ view: WKWebView) { web = view }
}
