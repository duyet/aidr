import SwiftUI

public enum ShareCardAspect: String, CaseIterable, Identifiable, Sendable, Codable {
  case portrait
  case square
  case story

  public var id: String { rawValue }

  public static let renderScale: CGFloat = 3

  public var size: CGSize {
    switch self {
    case .portrait: CGSize(width: 360, height: 450)
    case .square: CGSize(width: 360, height: 360)
    case .story: CGSize(width: 360, height: 640)
    }
  }

  public var label: String {
    switch self {
    case .portrait: "4:5"
    case .square: "1:1"
    case .story: "9:16"
    }
  }

  public var pixelSize: CGSize {
    CGSize(width: size.width * Self.renderScale, height: size.height * Self.renderScale)
  }

  var headlineSize: CGFloat {
    switch self {
    case .portrait: 21
    case .square: 19
    case .story: 25
    }
  }

  var headlineLines: Int {
    switch self {
    case .portrait: 5
    case .square: 4
    case .story: 9
    }
  }

  static let headlineMinimumScale: CGFloat = 0.75

  var summaryLines: Int {
    switch self {
    case .portrait: 4
    case .square: 3
    case .story: 11
    }
  }

  var imageMaxHeight: CGFloat {
    switch self {
    case .portrait: 200
    case .square: 140
    case .story: 320
    }
  }
}

public enum ShareCardBackground: Hashable, Sendable, Codable {
  case blur
  case photo(String)
  case custom
  case gradient(Int)
  case solid(Int)
}

public struct ShareCardPhoto: Sendable, Identifiable, Equatable {
  public let id: String
  public let en: String
  public let vi: String

  public var asset: String { "SharePhoto-\(id)" }
  public func name(_ lang: Lang) -> String { lang == .vi ? vi : en }
}

public enum ShareCardPalette {
  public static let photos: [ShareCardPhoto] = [
    ShareCardPhoto(id: "fog", en: "Fog", vi: "Sương mù"),
    ShareCardPhoto(id: "ocean", en: "Sea", vi: "Biển"),
    ShareCardPhoto(id: "dusk", en: "Dusk", vi: "Chạng vạng"),
    ShareCardPhoto(id: "city", en: "City", vi: "Thành phố"),
    ShareCardPhoto(id: "leaves", en: "Leaves", vi: "Lá"),
    ShareCardPhoto(id: "dunes", en: "Dunes", vi: "Cồn cát"),
    ShareCardPhoto(id: "aurora", en: "Aurora", vi: "Cực quang"),
    ShareCardPhoto(id: "paper", en: "Fibre paper", vi: "Giấy sợi"),
    ShareCardPhoto(id: "concrete", en: "Concrete", vi: "Bê tông"),
    ShareCardPhoto(id: "bloom", en: "Bloom", vi: "Hoa"),
  ]

  public static func photo(_ id: String) -> ShareCardPhoto? { photos.first { $0.id == id } }
  public static var firstPhoto: ShareCardBackground { .photo(photos[0].id) }

  public struct Swatch: Sendable {
    public let hex: [String]
    public let en: String
    public let vi: String

    public func name(_ lang: Lang) -> String { lang == .vi ? vi : en }
  }

  public static let gradients: [Swatch] = [
    Swatch(hex: ["#f5c518", "#ffe27a"], en: "AI;DR yellow", vi: "Vàng AI;DR"),
    Swatch(hex: ["#ff9966", "#ff5e62"], en: "Sunset", vi: "Hoàng hôn"),
    Swatch(hex: ["#36d1dc", "#5b86e5"], en: "Ocean", vi: "Đại dương"),
    Swatch(hex: ["#a18cd1", "#fbc2eb"], en: "Violet", vi: "Tím"),
    Swatch(hex: ["#84fab0", "#8fd3f4"], en: "Mint", vi: "Bạc hà"),
    Swatch(hex: ["#3a3d44", "#15161a"], en: "Graphite", vi: "Than chì"),
  ]

  public static let solids: [Swatch] = [
    Swatch(hex: ["#f5f4ee"], en: "Paper", vi: "Giấy"),
    Swatch(hex: ["#1f1e1d"], en: "Ink", vi: "Mực"),
    Swatch(hex: ["#f5c518"], en: "Yellow", vi: "Vàng"),
    Swatch(hex: ["#1d4ed8"], en: "Blue", vi: "Xanh dương"),
    Swatch(hex: ["#be185d"], en: "Pink", vi: "Hồng"),
    Swatch(hex: ["#0f766e"], en: "Teal", vi: "Xanh ngọc"),
  ]

  public static func backgrounds(withBlur: Bool, withCustom: Bool = false) -> [ShareCardBackground] {
    var out: [ShareCardBackground] = withBlur ? [.blur] : []
    out += photos.map { ShareCardBackground.photo($0.id) }
    if withCustom { out.append(.custom) }
    out += gradients.indices.map { ShareCardBackground.gradient($0) }
    out += solids.indices.map { ShareCardBackground.solid($0) }
    return out
  }

  public static func gradient(_ index: Int) -> LinearGradient {
    let swatch = gradients[min(max(index, 0), gradients.count - 1)]
    return LinearGradient(
      colors: swatch.hex.map { Color(hex: $0) }, startPoint: .topLeading, endPoint: .bottomTrailing)
  }

  public static func solid(_ index: Int) -> Color {
    Color(hex: solids[min(max(index, 0), solids.count - 1)].hex[0])
  }

  public static func name(_ background: ShareCardBackground, lang: Lang) -> String {
    switch background {
    case .blur: lang == .vi ? "Ảnh mờ" : "Blurred image"
    case .photo(let id):
      (lang == .vi ? "Ảnh: " : "Photo: ") + (photo(id)?.name(lang) ?? photos[0].name(lang))
    case .custom: lang == .vi ? "Ảnh của bạn" : "Your photo"
    case .gradient(let i): gradients[min(max(i, 0), gradients.count - 1)].name(lang)
    case .solid(let i): solids[min(max(i, 0), solids.count - 1)].name(lang)
    }
  }

  public static func identifier(_ background: ShareCardBackground) -> String {
    switch background {
    case .blur: "blur"
    case .photo(let id): "photo-\(id)"
    case .custom: "custom"
    case .gradient(let i): "gradient-\(i)"
    case .solid(let i): "solid-\(i)"
    }
  }
}

public struct ShareCardStyle: Equatable, Sendable, Codable {
  public static let paddingRange: ClosedRange<Double> = 0...48
  public static let radiusRange: ClosedRange<Double> = 0...36
  public static let shadowRange: ClosedRange<Double> = 0...1
  public static let textScaleRange: ClosedRange<Double> = 0.8...1.4

  public var aspect: ShareCardAspect = .portrait
  public var background: ShareCardBackground = .gradient(0)
  public var padding: Double = 22
  public var cornerRadius: Double = 22
  public var shadow: Double = 0.4
  public var headlineScale: Double = 1
  public var summaryScale: Double = 1

  public init() {}

  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    let d = ShareCardStyle()
    aspect = (try? c.decodeIfPresent(ShareCardAspect.self, forKey: .aspect)) ?? d.aspect
    background = (try? c.decodeIfPresent(ShareCardBackground.self, forKey: .background)) ?? d.background
    padding = (try? c.decodeIfPresent(Double.self, forKey: .padding)) ?? d.padding
    cornerRadius = (try? c.decodeIfPresent(Double.self, forKey: .cornerRadius)) ?? d.cornerRadius
    shadow = (try? c.decodeIfPresent(Double.self, forKey: .shadow)) ?? d.shadow
    headlineScale = (try? c.decodeIfPresent(Double.self, forKey: .headlineScale)) ?? d.headlineScale
    summaryScale = (try? c.decodeIfPresent(Double.self, forKey: .summaryScale)) ?? d.summaryScale
  }

  public func resolved(hasStoryImage: Bool, hasCustom: Bool) -> ShareCardStyle {
    var out = self
    switch background {
    case .blur where !hasStoryImage: out.background = ShareCardPalette.firstPhoto
    case .custom where !hasCustom: out.background = ShareCardPalette.firstPhoto
    case .photo(let id) where ShareCardPalette.photo(id) == nil: out.background = ShareCardPalette.firstPhoto
    default: break
    }
    out.padding = min(max(padding, Self.paddingRange.lowerBound), Self.paddingRange.upperBound)
    out.cornerRadius = min(max(cornerRadius, Self.radiusRange.lowerBound), Self.radiusRange.upperBound)
    out.shadow = min(max(shadow, Self.shadowRange.lowerBound), Self.shadowRange.upperBound)
    out.headlineScale = min(max(headlineScale, Self.textScaleRange.lowerBound), Self.textScaleRange.upperBound)
    out.summaryScale = min(max(summaryScale, Self.textScaleRange.lowerBound), Self.textScaleRange.upperBound)
    return out
  }
}
