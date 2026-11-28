import SwiftUI
import WebKit

/// The state of the day video's player, as the page reports it.
@MainActor
@Observable
final class BriefPlayer {
  enum State: String {
    /// No player is mounted.
    case idle
    /// Mounted, nothing playing yet.
    case loading
    case playing
    case paused
    /// The player reported an error or never started (YouTube can refuse an
    /// embed, for example with its "confirm you're not a bot" wall).
    case failed
  }

  private(set) var state: State = .idle
  /// A reel starts muted: the page autoplays, the reader opts into sound.
  private(set) var muted = true

  /// How long a player may take to start before the page gives up on it.
  static let startTimeout: Duration = .seconds(12)

  @ObservationIgnored fileprivate weak var web: WKWebView?
  @ObservationIgnored private var timeout: Task<Void, Never>?

  /// The page mounted or removed the player.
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

  /// A message from the page: `{type, value}`.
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

/// YouTube's IFrame player in a web view: inline, no controls, never taking a
/// touch (the page above it handles taps, so vertical swipes keep paging).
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
    // An aidr.today base URL gives the embed a referrer; a bare one can fail
    // with a player error.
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
