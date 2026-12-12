import SwiftUI

/// The logo as the app draws it: the ";" on its tile. The launch image is
/// this tile at 72 pt (scripts/make-app-icon.py), so the two change together.
public struct BrandMark: View {
  private let size: CGFloat
  private let tile: Color?
  private let ink: Color?
  private let dotOpacity: Double

  /// With no colors it takes the reader's accent. A share card passes its own,
  /// and the loading view dims the dot.
  public init(size: CGFloat = 22, tile: Color? = nil, ink: Color? = nil, dotOpacity: Double = 1) {
    self.size = size
    self.tile = tile
    self.ink = ink
    self.dotOpacity = dotOpacity
  }

  public var body: some View {
    let glyph = ink ?? Palette.signalInk
    ZStack {
      BrandGlyph(.comma).fill(glyph)
      BrandGlyph(.dot).fill(glyph).opacity(dotOpacity)
    }
    .frame(width: size, height: size * 0.56)
    .frame(width: size, height: size)
    .background(tile ?? Palette.signal, in: RoundedRectangle(cornerRadius: size * 0.2, style: .continuous))
    .accessibilityHidden(true)
  }
}
