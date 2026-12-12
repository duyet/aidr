import AIDRKit
import Network
import SwiftUI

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

enum NetworkPath {
  static func updates() -> AsyncStream<Bool> {
    AsyncStream { continuation in
      let box = MonitorBox()
      box.monitor.pathUpdateHandler = { path in continuation.yield(path.status == .satisfied) }
      continuation.onTermination = { _ in box.monitor.cancel() }
      box.monitor.start(queue: DispatchQueue(label: "oneni.aidr.network-path"))
    }
  }

  private final class MonitorBox: @unchecked Sendable {
    let monitor = NWPathMonitor()
  }
}
