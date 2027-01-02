import AIDRKit
import SwiftUI

struct SourceMarkView: View {
  let mark: SourceMark
  var size: CGFloat = 16

  #if DEBUG
    static let lettersOnly = AppStoreFixture.isRequested || AppStoreFixture.liveRequested
  #else
    static let lettersOnly = false
  #endif

  var body: some View {
    let side = Font.scaledSize(size, relativeTo: .caption)
    let shape = RoundedRectangle(cornerRadius: Radius.mark, style: .continuous)
    Group {
      if let asset = mark.asset, !Self.lettersOnly || mark.id == "anyrouter" {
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

/// One row at normal sizes. Its age, count and badges refuse to shrink, so from `accessibility1` the
/// same row is wider than the screen and widens the whole list. There it is text that wraps, with the
/// badges under it.
struct MetaLine<Trailing: View>: View {
  let meta: RowMeta
  var size: CGFloat = 12.5
  var weight: InterFont = .regular
  var ink: Color?
  @ViewBuilder var trailing: () -> Trailing

  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: Spacing.xs) {
          Text(meta.text)
          trailing()
        }
      } else {
        HStack(spacing: 6) {
          ViewThatFits(in: .horizontal) {
            line(withTopic: true)
            line(withTopic: false)
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel(meta.text)
          trailing()
        }
      }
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
      if let views = meta.viewText {
        if (withTopic && meta.topic != nil) || meta.source != nil || meta.age != nil { Text("·") }
        ViewCountMark(text: views, label: meta.viewLabel ?? views)
      }
    }
  }
}

/// Eye plus the short count. The accessible name is the full phrase, never the abbreviation.
struct ViewCountMark: View {
  let text: String
  let label: String

  var body: some View {
    HStack(spacing: 3) {
      Image(systemName: "eye")
        .font(.system(size: 11, weight: .medium))
        .accessibilityHidden(true)
      Text(text).lineLimit(1).fixedSize()
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
  }
}

extension MetaLine where Trailing == EmptyView {
  init(meta: RowMeta, size: CGFloat = 12.5, weight: InterFont = .regular, ink: Color? = nil) {
    self.init(meta: meta, size: size, weight: weight, ink: ink) { EmptyView() }
  }
}
