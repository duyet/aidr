import AIDRKit
import Charts
import SwiftUI

/// Horizontal bars of one source's scores. Relatives share a benchmark only
/// when they have that same source, so a lab's number is never drawn against
/// an independent run.
struct ModelScoreChart: View {
  let bars: [ModelChartBar]
  let models: [ModelChartModel]
  let lang: Lang

  private var comparing: Bool { Set(bars.map(\.modelKey)).count > 1 }
  private var rows: Int { Set(bars.map(\.benchmark)).count }
  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      ModelSectionTitle(text: t("Benchmark", "Benchmarks"))
      Chart(bars) { bar in
        BarMark(
          x: .value("Score", bar.value),
          y: .value("Benchmark", bar.label)
        )
        .foregroundStyle(by: .value("Model", bar.modelName))
        .position(by: .value("Model", bar.modelName))
        .annotation(position: .trailing) {
          if !comparing {
            Text(ModelSpecFormat.score(bar.value))
              .font(.inter(11, .medium, relativeTo: .caption2))
              .foregroundStyle(Palette.mutedForeground)
          }
        }
      }
      .chartForegroundStyleScale(range: seriesColors)
      .chartLegend(comparing ? .visible : .hidden)
      .chartXAxis {
        AxisMarks(values: .automatic(desiredCount: 4)) { _ in
          AxisGridLine().foregroundStyle(Palette.border)
          AxisValueLabel()
            .font(.inter(11, relativeTo: .caption2))
            .foregroundStyle(Palette.quietForeground)
        }
      }
      .chartYAxis {
        AxisMarks { _ in
          AxisValueLabel()
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(Palette.foreground)
        }
      }
      .frame(height: CGFloat(rows) * (comparing ? 44 : 32) + 12)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(spoken)
      .accessibilityIdentifier("model-score-chart")
      ModelFootnote(text: credit)
    }
  }

  private var seriesColors: [Color] {
    [Palette.accent, Palette.foreground, Palette.signal, Palette.keywordNumber]
  }

  private var credit: String {
    let aa = bars.contains { $0.source == "aa" }
    if aa {
      return t(
        "Số liệu của Artificial Analysis. AI;DR không tự chấm.",
        "Numbers from Artificial Analysis. AI;DR runs no tests.")
    }
    return t(
      "Số liệu do nguồn ghi trên từng điểm. AI;DR không tự chấm.",
      "Numbers are the ones the named source states. AI;DR runs no tests.")
  }

  private var spoken: String {
    let focus = models.first?.name ?? ""
    let top = bars.max { $0.value < $1.value }
    guard let top else { return focus }
    return "\(focus), \(top.label) \(ModelSpecFormat.score(top.value))"
  }
}

/// Score against price. The points on the line are the Pareto frontier:
/// nothing else is both cheaper and better. A fetch replaces the local
/// relatives with the full chart when it arrives.
struct ModelParetoView: View {
  let benchmark: String
  let label: String
  let local: [ParetoPoint]
  let highlight: Set<String>
  let focusKey: String
  let lang: Lang
  @State private var points: [ParetoPoint]
  @State private var xTitle: String

  init(benchmark: String, label: String, local: [ParetoPoint], highlight: Set<String>, focusKey: String, lang: Lang) {
    self.benchmark = benchmark
    self.label = label
    self.local = local
    self.highlight = highlight
    self.focusKey = focusKey
    self.lang = lang
    _points = State(initialValue: local)
    _xTitle = State(initialValue: lang.pick("USD / 1 triệu token", "USD / 1M tokens"))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    Group {
      if points.count >= 2 {
        VStack(alignment: .leading, spacing: Spacing.sm) {
          ModelSectionTitle(text: t("Điểm và giá", "Score and price"))
          chart
            .frame(height: 220)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("\(label). \(spoken)")
            .accessibilityIdentifier("model-pareto-chart")
          ModelFootnote(
            text: t(
              "Đường là biên Pareto: không model nào vừa rẻ hơn vừa điểm cao hơn. Nguồn: Artificial Analysis.",
              "The line is the Pareto frontier: no model is both cheaper and higher. Source: Artificial Analysis."))
        }
      }
    }
    .task(id: benchmark) { await load() }
  }

  private var chart: some View {
    let frontier = points.filter(\.frontier).sorted { $0.x < $1.x }
    return Chart {
      ForEach(frontier) { point in
        LineMark(
          x: .value("Cost", log10(point.x)),
          y: .value("Score", point.y)
        )
        .foregroundStyle(Palette.accent.opacity(0.85))
        .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round))
        .interpolationMethod(.linear)
      }
      ForEach(points) { point in
        PointMark(
          x: .value("Cost", log10(point.x)),
          y: .value("Score", point.y)
        )
        .symbolSize(CGFloat(point.key == focusKey ? 160 : (highlight.contains(point.key) ? 90 : 40)))
        .foregroundStyle(color(point))
        .annotation(position: .top, alignment: .leading) {
          if point.key == focusKey || (point.frontier && points.count <= 8) {
            Text(point.name)
              .font(.inter(10, .medium, relativeTo: .caption2))
              .foregroundStyle(Palette.mutedForeground)
              .lineLimit(1)
          }
        }
      }
    }
    .chartXAxisLabel(xTitle)
    .chartYAxisLabel(label)
    .chartXAxis {
      AxisMarks(values: xTicks) { value in
        AxisGridLine().foregroundStyle(Palette.border)
        AxisValueLabel {
          if let raw = value.as(Double.self) {
            Text(ModelSpecFormat.usd(pow(10, raw)))
              .font(.inter(11, relativeTo: .caption2))
          }
        }
        .foregroundStyle(Palette.quietForeground)
      }
    }
    .chartYAxis {
      AxisMarks(values: .automatic(desiredCount: 4)) { _ in
        AxisGridLine().foregroundStyle(Palette.border)
        AxisValueLabel()
          .font(.inter(11, relativeTo: .caption2))
          .foregroundStyle(Palette.quietForeground)
      }
    }
    .chartLegend(.hidden)
  }

  private var xTicks: [Double] {
    let logs = points.map { log10($0.x) }.filter(\.isFinite)
    guard let lo = logs.min(), let hi = logs.max() else { return [] }
    if hi - lo < 0.05 { return [lo] }
    return [lo, (lo + hi) / 2, hi]
  }

  private func color(_ point: ParetoPoint) -> Color {
    if point.key == focusKey { return Palette.accent }
    if point.frontier { return Palette.foreground }
    return Palette.quietForeground
  }

  private var spoken: String {
    guard let focus = points.first(where: { $0.key == focusKey }) else { return "" }
    return t(
      "\(focus.name) đạt \(ModelSpecFormat.score(focus.y)) với giá \(ModelSpecFormat.usd(focus.x))",
      "\(focus.name) scores \(ModelSpecFormat.score(focus.y)) at \(ModelSpecFormat.usd(focus.x))")
  }

  private func load() async {
    do {
      let chart = try await ContentClient.live.modelPareto(benchmark: benchmark, source: "aa", x: "price_per_m")
      if Task.isCancelled { return }
      let drawn = chart.drawn(highlighting: highlight.union([focusKey]))
      guard drawn.count >= 2 else { return }
      points = drawn
      xTitle =
        chart.xKind == "cost_per_task"
        ? t("USD / tác vụ", "USD / task")
        : t("USD / 1 triệu token", "USD / 1M tokens")
    } catch {
      // The relatives stay. A failed fetch is not an empty chart.
    }
  }
}
