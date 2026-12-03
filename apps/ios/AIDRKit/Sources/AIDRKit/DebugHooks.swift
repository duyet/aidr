import Foundation

/// Launch overrides for the UI tests and the App Store screenshot run. Debug
/// builds only: a Release build ignores them, so none of them reaches a reader.
enum DebugHooks {
  /// The origin the screenshot fixture answers on.
  static var fixtureBase: URL? {
    #if DEBUG
    return AppStoreFixture.isRequested ? AppStoreFixture.base : nil
    #else
    return nil
    #endif
  }

  /// The fixture's own cache folder, so a saved live feed never paints.
  static var fixtureCacheDirectory: URL? {
    #if DEBUG
    return AppStoreFixture.isRequested ? AppStoreFixture.cacheDirectory : nil
    #else
    return nil
    #endif
  }

  /// `AIDR_OFFLINE=1`: every API call fails as with no connection. The origin
  /// stays the real one, so thumbnail URLs match the ones an online run cached.
  static func offline(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> Bool {
    #if DEBUG
    return environment["AIDR_OFFLINE"] == "1"
    #else
    return false
    #endif
  }
}
