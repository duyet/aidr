import AIDRKit
import SwiftUI

/// The paper's generated diagram, drawn from `PaperFigure` data (apps/web PaperFigure.tsx).
struct PaperFigureView: View {
  let figure: PaperFigure
  let lang: Lang

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
    VStack(alignment: .leading, spacing: Spacing.md) {
      VStack(alignment: .leading, spacing: Spacing.xs) {
        Text(lang.pick("Sơ đồ nhanh", "At a glance"))
          .font(.mono(11, weight: .semibold))
          .textCase(.uppercase)
          .foregroundStyle(Palette.mutedForeground)
        Text(figure.caption)
          .font(.inter(14, relativeTo: .subheadline))
          .foregroundStyle(Palette.body)
          .fixedSize(horizontal: false, vertical: true)
      }
      .accessibilityElement(children: .combine)
      switch figure {
      case let .flow(_, stages, edges):
        FigureFlow(stages: stages, edges: edges, lang: lang)
      case let .compare(_, baseline, method, rows):
        FigureCompare(baseline: baseline, method: method, rows: rows, lang: lang)
      }
    }
    .padding(Spacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.muted.opacity(0.45), in: shape)
    .overlay(shape.strokeBorder(Palette.border))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("paper-figure")
  }
}

/// Stages top to bottom, boxes of a stage in equal columns, arrows aimed at column centers.
private struct FigureFlow: View {
  let stages: [[PaperFigureNode]]
  let edges: [PaperFigureEdge]
  let lang: Lang

  var body: some View {
    VStack(spacing: 0) {
      ForEach(Array(stages.enumerated()), id: \.offset) { index, stage in
        if index > 0 {
          FigureArrows(from: stages[index - 1], to: stage, edges: edges)
        }
        HStack(alignment: .top, spacing: 0) {
          ForEach(stage, id: \.id) { node in
            FigureBox(
              node: node,
              last: index == stages.count - 1,
              next: PaperFigure.next(of: node.id, stages: stages, edges: edges),
              lang: lang
            )
            .padding(.horizontal, 3)
            .frame(maxWidth: .infinity)
          }
        }
        .fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}

private struct FigureBox: View {
  let node: PaperFigureNode
  let last: Bool
  let next: [String]
  let lang: Lang

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
    VStack(spacing: 4) {
      Text(node.label)
        .font(.inter(14, .semibold, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
      if let detail = node.detail {
        Text(detail)
          .font(.inter(12.5, relativeTo: .caption))
          .foregroundStyle(Palette.mutedForeground)
      }
    }
    .multilineTextAlignment(.center)
    .fixedSize(horizontal: false, vertical: true)
    .padding(.horizontal, 10)
    .padding(.vertical, 8)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(last ? Palette.signal.opacity(0.13) : Palette.card, in: shape)
    .overlay(shape.strokeBorder(last ? Palette.signal.opacity(0.55) : Palette.border))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
    .accessibilityIdentifier("paper-figure-node-\(node.id)")
  }

  private var label: String {
    let head = [node.label, node.detail].compactMap { $0 }.joined(separator: ". ")
    guard !next.isEmpty else { return head }
    return "\(head), \(lang.pick("dẫn tới", "leads to")): \(next.joined(separator: ", "))"
  }
}

private struct FigureArrows: View {
  let from: [PaperFigureNode]
  let to: [PaperFigureNode]
  let edges: [PaperFigureEdge]

  var body: some View {
    Canvas { context, size in
      let tip: CGFloat = 5
      func x(_ id: String, in nodes: [PaperFigureNode]) -> CGFloat? {
        guard let i = nodes.firstIndex(where: { $0.id == id }) else { return nil }
        return (CGFloat(i) + 0.5) / CGFloat(nodes.count) * size.width
      }
      let bottom = size.height - tip
      for edge in edges {
        guard let x1 = x(edge.from, in: from), let x2 = x(edge.to, in: to) else { continue }
        var line = Path()
        line.move(to: CGPoint(x: x1, y: 0))
        line.addCurve(
          to: CGPoint(x: x2, y: bottom),
          control1: CGPoint(x: x1, y: bottom / 2),
          control2: CGPoint(x: x2, y: bottom / 2))
        context.stroke(line, with: .color(Palette.mutedForeground), lineWidth: 1.5)
      }
      for node in to {
        guard let cx = x(node.id, in: to) else { continue }
        var head = Path()
        head.move(to: CGPoint(x: cx - 4, y: bottom))
        head.addLine(to: CGPoint(x: cx + 4, y: bottom))
        head.addLine(to: CGPoint(x: cx, y: size.height))
        head.closeSubpath()
        context.fill(head, with: .color(Palette.mutedForeground))
      }
    }
    .frame(height: 24)
    .accessibilityHidden(true)
  }
}

private struct FigureCompare: View {
  let baseline: String
  let method: String
  let rows: [PaperFigureRow]
  let lang: Lang

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 10, style: .continuous)
    VStack(spacing: 0) {
      FigureCompareRow(
        aspect: lang.pick("Khía cạnh", "Aspect"), baseline: baseline, method: method, header: true)
      ForEach(rows, id: \.aspect) { row in
        Divider().overlay(Palette.border)
        FigureCompareRow(aspect: row.aspect, baseline: row.baseline, method: row.method, header: false)
          .accessibilityElement(children: .ignore)
          .accessibilityLabel("\(row.aspect). \(baseline): \(row.baseline). \(method): \(row.method)")
      }
    }
    .clipShape(shape)
    .overlay(shape.strokeBorder(Palette.border))
  }
}

private struct FigureCompareRow: View {
  let aspect: String
  let baseline: String
  let method: String
  let header: Bool

  var body: some View {
    HStack(alignment: .top, spacing: 0) {
      cell(aspect, ink: header ? Palette.mutedForeground : Palette.foreground, weight: header ? .semibold : .medium)
      cell(baseline, ink: header ? Palette.foreground : Palette.body, weight: header ? .semibold : .regular)
      cell(method, ink: Palette.foreground, weight: header ? .semibold : .regular)
        .background(Palette.signal.opacity(0.13))
    }
    .fixedSize(horizontal: false, vertical: true)
    .background(header ? Palette.muted : Color.clear)
  }

  private func cell(_ text: String, ink: Color, weight: InterFont) -> some View {
    Text(text)
      .font(.inter(13.5, weight, relativeTo: .footnote))
      .foregroundStyle(ink)
      .fixedSize(horizontal: false, vertical: true)
      .padding(.horizontal, 10)
      .padding(.vertical, 8)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}
