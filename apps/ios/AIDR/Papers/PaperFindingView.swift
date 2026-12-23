import AIDRKit
import SwiftUI

/// The picture of a paper's main result: the result as the title, the drawing,
/// then what to look at.
struct PaperFindingView: View {
  let finding: PaperFinding
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Text(finding.title)
        .font(.inter(17, .semibold, relativeTo: .headline))
        .foregroundStyle(Palette.foreground)
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityAddTraits(.isHeader)
      picture
      Text(finding.caption)
        .font(.inter(14, relativeTo: .subheadline))
        .lineSpacing(2)
        .foregroundStyle(Palette.body)
        .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("paper-finding")
  }

  @ViewBuilder private var picture: some View {
    switch finding.picture {
    case let .scatter(x, y, points):
      FindingScatter(x: x, y: y, points: points, lang: lang)
    case let .lines(scale, ticks, y, series):
      FindingLines(scale: scale, ticks: ticks, y: y, series: series, lang: lang)
    case let .dots(total, filled, says, split):
      VStack(alignment: .leading, spacing: Spacing.md) {
        FindingDots(total: total, filled: filled)
          .accessibilityElement()
          .accessibilityLabel(lang.pick("\(filled) trên \(total)", "\(filled) of \(total)"))
        Text(says)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.body)
          .fixedSize(horizontal: false, vertical: true)
        if let split {
          FindingBars(title: split.label, unit: split.unit, bars: split.bars, lang: lang)
        }
      }
    case let .bars(y, bars):
      FindingBars(title: y.label, unit: y.unit, bars: bars, lang: lang)
    }
  }
}

@MainActor private enum FindingText {
  static func number(_ value: Double, _ lang: Lang) -> String {
    value.formatted(.number.precision(.fractionLength(0...2)).locale(lang.locale))
  }

  /// "58%", "1.731 USD": a unit in letters stands off the number.
  static func value(_ value: Double, _ unit: String, _ lang: Lang) -> String {
    let gap = unit.first?.isLetter == true ? " " : ""
    return number(value, lang) + gap + unit
  }

  static func label(_ text: String, main: Bool = false) -> Text {
    Text(text)
      .font(.inter(12, main ? .semibold : .regular, relativeTo: .caption))
      .foregroundStyle(main ? Palette.foreground : Palette.mutedForeground)
  }
}

/// The plot both charts share: lines and numbers for y, names and numbers for x.
@MainActor private struct FindingPlot {
  let box: CGRect
  let y: FindingScale

  init(_ context: GraphicsContext, _ size: CGSize, y: FindingScale, lang: Lang) {
    self.y = y
    let numbers = y.ticks.map { context.resolve(FindingText.label(FindingText.number($0, lang))) }
    let sizes = numbers.map { $0.measure(in: size) }
    let left = (sizes.map(\.width).max() ?? 0) + 8
    let line = sizes.map(\.height).max() ?? 14
    box = CGRect(x: left, y: line / 2, width: max(1, size.width - left - 4), height: max(1, size.height - line * 2))
    for (index, tick) in y.ticks.enumerated() {
      let level = self.level(tick)
      var rule = Path()
      rule.move(to: CGPoint(x: box.minX, y: level))
      rule.addLine(to: CGPoint(x: box.maxX, y: level))
      context.stroke(rule, with: .color(Palette.border), lineWidth: 1)
      context.draw(numbers[index], at: CGPoint(x: box.minX - 8, y: level), anchor: .trailing)
    }
  }

  func level(_ value: Double) -> CGFloat { box.maxY - y.at(value) * box.height }

  /// A number or name under the plot, kept inside its edges.
  func under(_ context: GraphicsContext, _ size: CGSize, _ text: String, x: CGFloat) {
    let resolved = context.resolve(FindingText.label(text))
    let half = resolved.measure(in: size).width / 2
    let center = min(max(x, half), size.width - half)
    context.draw(resolved, at: CGPoint(x: center, y: box.maxY + 6), anchor: .top)
  }

  static func dot(_ context: GraphicsContext, _ center: CGPoint, main: Bool) {
    let r: CGFloat = main ? 6.5 : 5
    func circle(_ r: CGFloat) -> Path {
      Path(ellipseIn: CGRect(x: center.x - r, y: center.y - r, width: 2 * r, height: 2 * r))
    }
    context.fill(circle(r + 2), with: .color(Palette.background))
    context.fill(circle(r), with: .color(main ? Palette.signal : Palette.mutedForeground))
  }
}

/// The name of each axis: y above the plot on the left, x below it on the right.
private struct FindingAxes<Plot: View>: View {
  let x: String
  let y: String
  @ViewBuilder let plot: () -> Plot
  @ScaledMetric(relativeTo: .caption) private var height: CGFloat = 220

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      FindingText.label(y)
        .fixedSize(horizontal: false, vertical: true)
      plot().frame(height: height)
      FindingText.label(x)
        .multilineTextAlignment(.trailing)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
  }
}

private struct FindingScatter: View {
  let x: PaperFinding.Axis
  let y: PaperFinding.Axis
  let points: [PaperFinding.Point]
  let lang: Lang

  var body: some View {
    let across = FindingScale(points.map(\.x), fromZero: true)
    let up = FindingScale(points.map(\.y), fromZero: false)
    FindingAxes(x: x.title, y: y.title) {
      Canvas { context, size in
        let plot = FindingPlot(context, size, y: up, lang: lang)
        func along(_ value: Double) -> CGFloat { plot.box.minX + 8 + across.at(value) * (plot.box.width - 16) }
        for tick in across.ticks {
          plot.under(context, size, FindingText.number(tick, lang), x: along(tick))
        }
        let dots = points.map { CGPoint(x: along($0.x), y: plot.level($0.y)) }
        let names = points.map { context.resolve(FindingText.label($0.label, main: $0.main == true)) }
        let spots = FindingLabels.place(
          dots: dots, sizes: names.map { $0.measure(in: size) },
          first: points.firstIndex { $0.main == true }, in: plot.box)
        for (index, point) in points.enumerated() {
          FindingPlot.dot(context, dots[index], main: point.main == true)
          if let spot = spots[index] { context.draw(names[index], at: spot.origin, anchor: .topLeading) }
        }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
  }

  private var spoken: String {
    let rows = points.map {
      "\($0.label): \(FindingText.value($0.y, y.unit, lang)), \(FindingText.value($0.x, x.unit, lang))"
    }
    return "\(y.title); \(x.title). " + rows.joined(separator: "; ")
  }
}

private struct FindingLines: View {
  let scale: String
  let ticks: [String]
  let y: PaperFinding.Axis
  let series: [PaperFinding.Series]
  let lang: Lang

  var body: some View {
    let up = FindingScale(series.flatMap(\.values), fromZero: false)
    // The main line is drawn last, on top.
    let ordered = series.filter { $0.main != true } + series.filter { $0.main == true }
    FindingAxes(x: scale, y: y.title) {
      Canvas { context, size in
        let plot = FindingPlot(context, size, y: up, lang: lang)
        func along(_ index: Int) -> CGFloat {
          plot.box.minX + 20 + CGFloat(index) / CGFloat(max(1, ticks.count - 1)) * (plot.box.width - 40)
        }
        for (index, tick) in ticks.enumerated() {
          plot.under(context, size, tick, x: along(index))
        }
        let top = series.compactMap(\.values.last).max()
        for line in ordered {
          let main = line.main == true
          let dots = line.values.enumerated().map { CGPoint(x: along($0.offset), y: plot.level($0.element)) }
          var path = Path()
          path.addLines(dots)
          context.stroke(
            path, with: .color(main ? Palette.signal : Palette.mutedForeground),
            style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
          for dot in dots { FindingPlot.dot(context, dot, main: main) }
          guard let last = line.values.last else { continue }
          // Clear of the line's last stretch, which the name lies along.
          let end = dots.suffix(2).map(\.y)
          let above = last == top
          let name = context.resolve(
            FindingText.label("\(line.label) \(FindingText.value(last, y.unit, lang))", main: main))
          context.draw(
            name, at: CGPoint(x: plot.box.maxX, y: above ? (end.min() ?? 0) - 10 : (end.max() ?? 0) + 10),
            anchor: above ? .bottomTrailing : .topTrailing)
        }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
  }

  private var spoken: String {
    let rows = series.map { line in
      let values = zip(ticks, line.values).map { "\($0) \(FindingText.value($1, y.unit, lang))" }
      return "\(line.label): \(values.joined(separator: ", "))"
    }
    return "\(y.title); \(scale). " + rows.joined(separator: "; ")
  }
}

/// One dot for each thing, filled for each success.
private struct FindingDots: View {
  let total: Int
  let filled: Int
  private let perRow = 14

  var body: some View {
    let rows = (total + perRow - 1) / perRow
    Canvas { context, size in
      let step = size.width / CGFloat(perRow)
      let r = min(10, step / 2 - 2)
      for index in 0..<total {
        let center = CGPoint(
          x: (CGFloat(index % perRow) + 0.5) * step, y: (CGFloat(index / perRow) + 0.5) * step)
        let on = index < filled
        let radius = on ? r : r - 0.75
        let circle = Path(
          ellipseIn: CGRect(x: center.x - radius, y: center.y - radius, width: 2 * radius, height: 2 * radius))
        if on {
          context.fill(circle, with: .color(Palette.signal))
        } else {
          context.stroke(circle, with: .color(Palette.mutedForeground), lineWidth: 1.5)
        }
      }
    }
    .aspectRatio(CGFloat(perRow) / CGFloat(rows), contentMode: .fit)
  }
}

/// One bar for each method, the name above it so a long one never wraps on the bar.
private struct FindingBars: View {
  let title: String
  let unit: String
  let bars: [PaperFinding.Bar]
  let lang: Lang

  var body: some View {
    let top = max(bars.map(\.value).max() ?? 0, 0)
    VStack(alignment: .leading, spacing: 10) {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
        .fixedSize(horizontal: false, vertical: true)
      ForEach(Array(bars.enumerated()), id: \.offset) { _, bar in
        VStack(alignment: .leading, spacing: 4) {
          HStack(alignment: .firstTextBaseline, spacing: Spacing.sm) {
            FindingText.label(bar.label, main: bar.main == true)
            Spacer(minLength: 0)
            Text(FindingText.value(bar.value, unit, lang))
              .font(.inter(12, .semibold, relativeTo: .caption))
              .monospacedDigit()
              .foregroundStyle(Palette.foreground)
              .fixedSize()
          }
          GeometryReader { geo in
            ZStack(alignment: .leading) {
              Capsule().fill(Palette.muted)
              Capsule()
                .fill(bar.main == true ? Palette.signal : Palette.mutedForeground.opacity(0.55))
                .frame(width: top > 0 ? max(4, geo.size.width * CGFloat(max(bar.value, 0) / top)) : 4)
            }
          }
          .frame(height: 8)
        }
        .accessibilityElement(children: .combine)
      }
    }
  }
}
