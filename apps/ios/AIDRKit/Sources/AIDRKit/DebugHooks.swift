import Foundation

enum DebugHooks {
  static var fixtureBase: URL? {
    #if DEBUG
    return AppStoreFixture.isRequested ? AppStoreFixture.base : nil
    #else
    return nil
    #endif
  }

  static var fixtureCacheDirectory: URL? {
    #if DEBUG
    return AppStoreFixture.isRequested ? AppStoreFixture.cacheDirectory : nil
    #else
    return nil
    #endif
  }

  static func offline(_ environment: [String: String] = ProcessInfo.processInfo.environment) -> Bool {
    #if DEBUG
    return environment["AIDR_OFFLINE"] == "1"
    #else
    return false
    #endif
  }
}
