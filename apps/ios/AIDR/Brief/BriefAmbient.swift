import AIDRKit
import SwiftUI

struct BriefAmbientBackground: View {
  let url: URL?

  @State private var tint: AmbientTint?
  @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @Environment(\.colorSchemeContrast) private var contrast
  @Environment(\.colorScheme) private var scheme

  static let paper = Color(hex: "#161513")

  init(url: URL?) {
    self.url = url
    _tint = State(initialValue: url.flatMap { AmbientTintStore.shared.cached($0) })
  }

  private var washed: Bool { !reduceTransparency && contrast == .standard }

  private var base: Color { scheme == .dark ? Self.paper : Palette.background }

  var body: some View {
    ZStack {
      base
      if washed, let tint {
        let wash = Self.color(scheme == .dark ? Ambient.wash(for: tint) : Ambient.lightWash(for: tint))
        LinearGradient(
          stops: [
            .init(color: base, location: 0),
            .init(color: wash, location: 0.3),
            .init(color: wash, location: 0.7),
            .init(color: base, location: 1),
          ], startPoint: .top, endPoint: .bottom)
      }
    }
    .ignoresSafeArea()
    .accessibilityHidden(true)
    .task(id: url) {
      guard washed, let url else { return }
      let found = await AmbientTintStore.shared.tint(for: url)
      if Task.isCancelled || found == tint { return }
      withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.6)) { tint = found }
    }
  }

  private static func color(_ tint: AmbientTint) -> Color {
    Color(red: tint.red, green: tint.green, blue: tint.blue)
  }
}
