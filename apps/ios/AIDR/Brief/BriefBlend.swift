import AIDRKit
import SwiftUI

/// The soft backdrop of the cover, day, end and closing pages: a mesh of the
/// colors of the day's lead picture, or of its topic, washed thin over the
/// reader's paper so text keeps its contrast in light and dark. It holds
/// still: only the cross-fade between two days moves, and the pager turns that
/// off under Reduce Motion. The E-ink and Newspaper looks keep flat paper.
struct BriefBlend: View {
  /// The lead picture's 48 pixel copy, when the day has one.
  let lead: URL?
  let tint: TopicColor?
  @State private var sample: [BriefSwatch.RGB]?
  /// With a picture to read, the mesh waits for it, so it does not change
  /// colors a moment after the page appears.
  @State private var ready: Bool
  @Environment(\.colorScheme) private var scheme
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  init(lead: URL?, tint: TopicColor?) {
    self.lead = lead
    self.tint = tint
    _ready = State(initialValue: lead == nil)
  }

  var body: some View {
    ZStack {
      Palette.background
      if ReaderStyle.current.cardSurfaces {
        BriefMesh(colors: colors)
          .opacity(ready ? 1 : 0)
      }
    }
    .ignoresSafeArea()
    .task(id: lead) { await read() }
    .accessibilityHidden(true)
  }

  /// A thin wash: strong enough to see, light enough that the muted text
  /// color keeps 4.5 to 1 against the strongest corner.
  private var colors: [Color] {
    let dark = scheme == .dark
    return BriefSwatch.cells(sample: sample, tint: tint).map { cell in
      // Dark paper takes darker hues, or the muted text loses its contrast.
      let k = dark ? 0.72 : 1
      return Color(red: cell.r * k, green: cell.g * k, blue: cell.b * k).opacity(dark ? 0.18 : 0.13)
    }
  }

  private func read() async {
    defer { withAnimation(reduceMotion ? nil : .easeIn(duration: 0.6)) { ready = true } }
    guard let lead else {
      sample = nil
      return
    }
    guard let loaded = await ImagePipeline.shared.load(lead, maxPixel: ImagePipeline.backdrop),
      !loaded.isBlank, let cg = loaded.image.cgImage
    else {
      sample = nil
      return
    }
    let grid = BriefSwatch.grid(of: cg)
    sample = grid.count == BriefSwatch.side * BriefSwatch.side ? grid : nil
  }
}

/// A 3 by 3 mesh gradient, its inner points nudged off the grid so the
/// color pools look like clouds, not a lattice.
struct BriefMesh: View {
  let colors: [Color]

  var body: some View {
    MeshGradient(width: 3, height: 3, points: Self.points, colors: colors)
  }

  static let points: [SIMD2<Float>] = [
    [0, 0], [0.46, 0], [1, 0],
    [0, 0.56], [0.56, 0.44], [1, 0.4],
    [0, 1], [0.6, 1], [1, 1],
  ]
}
