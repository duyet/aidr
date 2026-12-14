import AIDRKit
import SwiftUI

/// What a row or header needs to draw a paper's picture.
struct PaperThumbSpec {
  var url: URL?
  var title: String
  var paperId: String?
}

extension PaperOfDay {
  var thumb: PaperThumbSpec { PaperThumbSpec(url: thumbnailURL, title: title, paperId: paperId) }
}

extension PaperListing {
  var thumb: PaperThumbSpec { PaperThumbSpec(url: thumbnailURL, title: title, paperId: paperId) }
}

extension MorePaper {
  var thumb: PaperThumbSpec {
    switch self {
    case .listing(let paper): paper.thumb
    case .pick(let paper): paper.thumb
    }
  }
}

/// A paper's picture in a 16:9 frame; the caller sets the width. With no
/// picture, or when it does not load, the frame shows a tile: the title's
/// initials on a color taken from the paper's id, so no paper is left blank.
/// Decorative for VoiceOver, since the title is next to it.
struct PaperThumbView: View {
  let spec: PaperThumbSpec
  var maxPixel = ImagePipeline.row
  var radius: CGFloat = Radius.picture

  private enum Phase { case loading, picture(UIImage), tile }

  @State private var phase = Phase.loading

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
    Color.clear
      .aspectRatio(16.0 / 9.0, contentMode: .fit)
      .overlay { content }
      .clipShape(shape)
      .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
      .task(id: spec.url) { await load() }
      .accessibilityHidden(true)
  }

  @ViewBuilder private var content: some View {
    switch phase {
    case .loading:
      Palette.muted
    case .picture(let image):
      // A figure is drawn on white, so the frame is white under it.
      Color.white.overlay { Image(uiImage: image).resizable().scaledToFill() }
    case .tile:
      tile
    }
  }

  private var tile: some View {
    let color = Palette.topic(PaperThumbnail.tileColor(paperId: spec.paperId))
    return Text(PaperThumbnail.initials(spec.title))
      .font(.system(size: 22, weight: .bold, design: .rounded))
      .minimumScaleFactor(0.4)
      .lineLimit(1)
      .foregroundStyle(color)
      .padding(4)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(color.opacity(0.15))
  }

  private func load() async {
    guard let url = spec.url else {
      phase = .tile
      return
    }
    if let hit = ImagePipeline.shared.cached(url, maxPixel: maxPixel) {
      phase = .picture(hit.image)
      return
    }
    phase = .loading
    if let loaded = await ImagePipeline.shared.load(url, maxPixel: maxPixel) {
      phase = .picture(loaded.image)
    } else if !Task.isCancelled {
      phase = .tile
    }
  }
}
