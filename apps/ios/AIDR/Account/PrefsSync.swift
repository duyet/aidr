import AIDRKit
import ClerkKit

@MainActor
enum PrefsSync {
  static let shared = PrefsSyncEngine(
    remote: PrefsClient.live(token: { try await Clerk.shared.auth.getToken() }),
    read: { ReaderPrefsStore.shared.prefs },
    write: { ReaderPrefsStore.shared.prefs = $0 },
    notifyChanged: { Task { await RefreshJob.reschedule() } })
}
