import AIDRKit
import SwiftUI

/// The paper as a flow, top to bottom: problem, key idea, the numbered steps
/// of how it works, the result, then its limits. Drawn from the explainer's
/// own fields; no figure from the paper is used (apps/web PaperDiagram.tsx).
struct PaperDiagram: View {
  let explainer: PaperExplainer
  let lang: Lang

  var body: some View {
    VStack(spacing: 0) {
      if let figure = explainer.figure {
        PaperFigureView(figure: figure, lang: lang)
          .padding(.bottom, Spacing.md)
      }
      PaperNode(symbol: "questionmark.circle", label: lang.pick("Vấn đề", "Problem"), id: "paper-node-problem") {
        PaperNodeText(explainer.problem)
      }
      PaperFlowArrow()
      PaperNode(symbol: "lightbulb", label: lang.pick("Ý tưởng chính", "Key idea"), id: "paper-node-idea") {
        PaperNodeText(explainer.idea)
      }
      PaperFlowArrow()
      PaperNode(symbol: "list.number", label: lang.pick("Cách hoạt động", "How it works"), id: "paper-node-steps") {
        PaperSteps(steps: explainer.steps, lang: lang)
      }
      PaperFlowArrow()
      PaperNode(symbol: "checkmark.circle", label: lang.pick("Kết quả", "Result"), id: "paper-node-result", tone: .result) {
        PaperNodeText(explainer.result, ink: Palette.foreground)
      }
      PaperLimits(text: explainer.limits, lang: lang)
        .padding(.top, Spacing.md)
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(lang.pick("Tóm tắt trực quan của paper", "Visual summary of the paper"))
    .accessibilityIdentifier("paper-diagram")
  }
}

/// One box of the flow, on paper. The result box takes a light wash of the signal.
private struct PaperNode<Content: View>: View {
  enum Tone { case plain, result }

  let symbol: String
  let label: String
  let id: String
  var tone: Tone = .plain
  @ViewBuilder let content: () -> Content

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Label(label, systemImage: symbol)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(tone == .result ? Palette.foreground : Palette.mutedForeground)
      content()
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, 14)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(tone == .result ? Palette.signal.opacity(0.13) : Palette.card, in: shape)
    .overlay(shape.strokeBorder(tone == .result ? Palette.signal.opacity(0.55) : Palette.border))
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier(id)
  }
}

private struct PaperNodeText: View {
  let text: String
  let ink: Color

  init(_ text: String, ink: Color = Palette.body) {
    self.text = text
    self.ink = ink
  }

  var body: some View {
    Text(text)
      .font(.inter(15.5, relativeTo: .body))
      .lineSpacing(2)
      .foregroundStyle(ink)
      .fixedSize(horizontal: false, vertical: true)
      .textSelection(.enabled)
  }
}

/// The steps in order, each numbered on a thin line that joins them.
private struct PaperSteps: View {
  let steps: [String]
  let lang: Lang
  @ScaledMetric(relativeTo: .footnote) private var dot: CGFloat = 22

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      ForEach(Array(steps.enumerated()), id: \.offset) { index, step in
        HStack(alignment: .top, spacing: 10) {
          Text(String(index + 1))
            .font(.mono(11, weight: .semibold))
            .foregroundStyle(Palette.foreground)
            .frame(width: dot, height: dot)
            .background(Palette.muted, in: Circle())
            .overlay(Circle().strokeBorder(Palette.border))
          Text(step)
            .font(.inter(14.5, relativeTo: .subheadline))
            .lineSpacing(2)
            .foregroundStyle(Palette.body)
            .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(lang.pick("Bước \(index + 1): \(step)", "Step \(index + 1): \(step)"))
      }
    }
    .background(alignment: .leading) {
      Rectangle()
        .fill(Palette.border)
        .frame(width: 1)
        .padding(.vertical, dot / 2)
        .offset(x: dot / 2 - 0.5)
        .accessibilityHidden(true)
    }
  }
}

private struct PaperFlowArrow: View {
  var body: some View {
    Image(systemName: "arrow.down")
      .font(.system(size: 13, weight: .semibold))
      .foregroundStyle(Palette.mutedForeground)
      .frame(height: 26)
      .accessibilityHidden(true)
  }
}

/// What the paper does not show, in a dashed outline under the flow.
private struct PaperLimits: View {
  let text: String
  let lang: Lang

  var body: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Label(lang.pick("Giới hạn", "Limits"), systemImage: "exclamationmark.triangle")
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
      Text(text)
        .font(.inter(14, relativeTo: .subheadline))
        .lineSpacing(2)
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.vertical, Spacing.md)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(
      RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        .strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("paper-node-limits")
  }
}
