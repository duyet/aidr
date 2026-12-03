import Foundation
import Testing

@testable import AIDRKit

/// The offline launch hook fails API calls without moving the origin, so the
/// thumbnail URLs of an offline relaunch are the ones the online run cached.
/// The notification switch follows the system permission.
struct OfflineHookTests {
  @Test func anOfflineClientFailsEveryCallAsWithNoConnection() async throws {
    let server = StubServer { _ in Reply(body: Data("{}".utf8)) }
    let client = APIClient(base: server.base, session: server.session, offline: true)
    await #expect(throws: URLError.self) { _ = try await client.get("api/feed") }
    #expect(server.requests.isEmpty, "nothing reached the network")
    do {
      _ = try await client.get("api/feed")
    } catch let error as URLError {
      #expect(error.code == .notConnectedToInternet)
    }
  }

  @Test func anOfflineClientKeepsTheOriginAThumbnailUrlIsBuiltFrom() throws {
    let online = APIClient()
    let offline = APIClient(offline: true)
    #expect(offline.base == online.base)
    let thumb = { (client: APIClient) in ThumbURL.url(base: client.base, itemId: "abcdef1234567890", image: "https://example.com/a.jpg") }
    #expect(thumb(offline) == thumb(online))
  }

  @Test func theHookNeedsTheEnvironmentValueOne() {
    #expect(DebugHooks.offline(["AIDR_OFFLINE": "1"]))
    #expect(!DebugHooks.offline(["AIDR_OFFLINE": "0"]))
    #expect(!DebugHooks.offline([:]))
  }

  @Test func theSwitchStaysOnOnlyWhileTheSystemAllowsNotifications() {
    #expect(NotifyAuthorization.authorized.keepsSwitchOn(true))
    #expect(!NotifyAuthorization.notDetermined.keepsSwitchOn(true), "a prompt never answered is off, like a denied one")
    #expect(!NotifyAuthorization.denied.keepsSwitchOn(true))
    #expect(!NotifyAuthorization.authorized.keepsSwitchOn(false), "allowing does not switch it on")
  }
}
