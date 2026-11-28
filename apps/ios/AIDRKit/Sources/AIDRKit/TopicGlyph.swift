import Foundation

/// The SF Symbol a topic wears on a picture placeholder.
public enum TopicGlyph {
  public static let fallback = "newspaper"

  static let symbols: [String: String] = [
    "models": "brain", "regulation": "building.columns", "products": "shippingbox",
    "agents": "sparkles", "research": "atom", "industry": "chart.line.uptrend.xyaxis",
    "legal": "scalemass", "infra": "server.rack", "releases": "arrow.up.circle",
    "chips": "cpu", "funding": "dollarsign.circle", "tools": "wrench.and.screwdriver",
    "frameworks": "square.stack.3d.up", "data": "cylinder.split.1x2",
    "open source": "chevron.left.forwardslash.chevron.right",
  ]

  /// Case and spaces do not matter; an unknown or missing category gets `fallback`.
  public static func symbol(forCategory category: String?) -> String {
    Topic.canonical(category).flatMap { symbols[$0] } ?? fallback
  }
}
