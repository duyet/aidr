import ClerkKit

/// The optional AI;DR account, run by Clerk (app_3IrnI6WK9DV7P5ghCnqrVTKzrQB,
/// production instance). Debug and Release use the same production instance:
/// no development key exists for this app yet.
enum AccountSetup {
  /// A publishable key only names the Clerk instance; it grants nothing and
  /// ships in every web page too. The secret key never reaches the app.
  static let publishableKey = "pk_live_Y2xlcmsuYWlkci50b2RheSQ"

  /// The key's own Frontend API host, clerk.aidr.today, answers with
  /// Cloudflare error 1000, so the app goes through the site's proxy, as the
  /// web does (apps/web/worker/clerk-proxy.ts).
  static let proxyURL = "https://aidr.today/__clerk"

  /// Call once, first thing at launch, before anything reads `Clerk.shared`.
  @MainActor
  static func configure() {
    Clerk.configure(publishableKey: publishableKey, options: .init(proxyUrl: proxyURL))
  }
}
