import ClerkKit

enum AccountSetup {
  static let publishableKey = "pk_live_Y2xlcmsuYWlkci50b2RheSQ"

  static let proxyURL = "https://aidr.today/__clerk"

  @MainActor
  static func configure() {
    Clerk.configure(publishableKey: publishableKey, options: .init(proxyUrl: proxyURL))
  }
}
