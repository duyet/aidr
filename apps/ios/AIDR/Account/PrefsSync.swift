import AIDRKit
import ClerkKit

/// The app's account sync: ReaderPrefsStore.shared and the notification
/// choices, through aidr.today/api/me/prefs with the Clerk session token.
/// RootHost tells it who is signed in and when the app comes back.
@MainActor
enum PrefsSync {
  static let shared = PrefsSyncEngine(
    remote: PrefsClient.live(token: { try await Clerk.shared.auth.getToken() }),
    read: { ReaderPrefsStore.shared.prefs },
    write: { ReaderPrefsStore.shared.prefs = $0 },
    // The account moved the daily time or a kind: the scheduled banners follow it.
    notifyChanged: { Task { await RefreshJob.reschedule() } })
}
