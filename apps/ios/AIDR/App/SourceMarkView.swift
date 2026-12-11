import AIDRKit
import SwiftUI

/// A publisher's mark at 16 pt in rows or 20 pt in sheets: its own icon when
/// the app bundles it, else the first letter of its name on a tint. Always
/// drawn beside the name, never alone; VoiceOver reads the name, so the mark
/// itself is hidden. E-ink draws it in grey like everything else.
struct SourceMarkView: View {
  let mark: SourceMark
  var size: CGFloat = 16

  /// App Store screenshots show letter tiles only: no third-party marks in store
  /// art. Both screenshot runs count: the invented fixture and the live one.
  #if DEBUG
    static let lettersOnly = AppStoreFixture.isRequested || AppStoreFixture.liveRequested
  #else
    static let lettersOnly = false
  #endif

  var body: some View {
    let side = Font.scaledSize(size, relativeTo: .caption)
    let shape = RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
    Group {
      if let asset = mark.asset, !Self.lettersOnly {
        // Most icons expect a light page under them; the white keeps a black
        // mark readable in dark mode.
        Image(asset)
          .resizable()
          .interpolation(.high)
          .scaledToFit()
          .background(Color.white)
      } else {
        Text(mark.letter)
          .font(.system(size: side * 0.62, weight: .bold))
          .foregroundStyle(Palette.topic(mark.tint))
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Palette.topic(mark.tint).opacity(0.15))
      }
    }
    .frame(width: side, height: side)
    .clipShape(shape)
    .overlay { shape.strokeBorder(Palette.border, lineWidth: 0.5) }
    .grayscale(ReaderStyle.current.appearance == .eink ? 1 : 0)
    .accessibilityHidden(true)
  }
}

/// Up to three marks, overlapping a little: the sources capsule.
struct SourceMarkStack: View {
  let marks: [SourceMark]
  var size: CGFloat = 14

  var body: some View {
    HStack(spacing: -size * 0.25) {
      ForEach(marks) { mark in
        SourceMarkView(mark: mark, size: size)
      }
    }
    .accessibilityHidden(true)
  }
}

/// The one meta line every row and the Feed page draw: the topic dot and
/// name, then the source's mark and name, then the age. When the line runs out
/// of room the topic name goes first, then the source name truncates.
struct MetaLine<Trailing: View>: View {
  let meta: RowMeta
  var size: CGFloat = 12.5
  var weight: InterFont = .regular
  var ink: Color?
  @ViewBuilder var trailing: () -> Trailing

  var body: some View {
    HStack(spacing: 6) {
      ViewThatFits(in: .horizontal) {
        line(withTopic: true)
        line(withTopic: false)
      }
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(meta.text)
      trailing()
    }
    .font(.inter(size, weight, relativeTo: .caption))
    .foregroundStyle(ink ?? Palette.mutedForeground)
  }

  private func line(withTopic: Bool) -> some View {
    HStack(spacing: 5) {
      if let color = meta.topicColor {
        Circle().fill(Palette.topic(color)).frame(width: 6, height: 6)
      }
      if withTopic, let topic = meta.topic {
        Text(topic).lineLimit(1).fixedSize()
        if meta.source != nil || meta.age != nil { Text("·") }
      }
      if let source = meta.source {
        SourceMarkView(mark: source, size: size + 2.5)
        Text(source.name).lineLimit(1)
      }
      if let age = meta.age {
        if meta.source != nil { Text("·") }
        Text(age).lineLimit(1).fixedSize()
      }
    }
  }
}

extension MetaLine where Trailing == EmptyView {
  init(meta: RowMeta, size: CGFloat = 12.5, weight: InterFont = .regular, ink: Color? = nil) {
    self.init(meta: meta, size: size, weight: weight, ink: ink) { EmptyView() }
  }
}
