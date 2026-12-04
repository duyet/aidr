import AIDRKit
import Network
import SwiftUI

/// "Couldn't load" with Try again, for a tab with nothing saved to show. The
/// button shows progress while a load runs, so a tap is never met with
/// nothing, and the screen tries once more by itself when the network returns.
struct LoadFailedView: View {
  let lang: Lang
  let isRetrying: Bool
  let retry: @MainActor () async -> Void

  var body: some View {
    ContentUnavailableView {
      Label(lang == .vi ? "Không tải được" : "Couldn't load", systemImage: "wifi.slash")
    } description: {
      Text(lang == .vi ? "Kiểm tra kết nối rồi thử lại." : "Check your connection and try again.")
    } actions: {
      Button {
        Task { await retry() }
      } label: {
        // The words keep their room under the spinner, so the button does not change size.
        Text(lang == .vi ? "Thử lại" : "Try again")
          .opacity(isRetrying ? 0 : 1)
          .overlay {
            if isRetrying { ProgressView() }
          }
      }
      .aidrGlassButton(prominent: true)
      .disabled(isRetrying)
      .accessibilityValue(Text(isRetrying ? (lang == .vi ? "Đang tải" : "Loading") : ""))
    }
    .task {
      var wasDown = false
      for await up in NetworkPath.updates() {
        if !up {
          wasDown = true
        } else if wasDown {
          wasDown = false
          await retry()
        }
      }
    }
  }
}

/// Whether the phone has a usable network path, each time that changes,
/// starting with the current one. The monitor stops when the stream ends.
enum NetworkPath {
  static func updates() -> AsyncStream<Bool> {
    AsyncStream { continuation in
      let box = MonitorBox()
      box.monitor.pathUpdateHandler = { path in continuation.yield(path.status == .satisfied) }
      continuation.onTermination = { _ in box.monitor.cancel() }
      box.monitor.start(queue: DispatchQueue(label: "oneni.aidr.network-path"))
    }
  }

  /// NWPathMonitor is used from its own queue and cancelled once.
  private final class MonitorBox: @unchecked Sendable {
    let monitor = NWPathMonitor()
  }
}
