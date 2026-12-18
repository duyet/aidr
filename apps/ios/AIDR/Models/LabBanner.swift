import AIDRKit
import SwiftUI

/// The heading of a model page. Each lab has its own field, ink, and a small geometric mark.
/// The mark is ours, not a copied logo. A lab we do not know gets the neutral card and its monogram.
struct LabBanner: View {
  let release: ModelRelease
  let lang: Lang

  private var kind: LabBannerKind { LabBannerKind.resolve(org: release.org) }
  private var paint: LabPaint { LabPaint.of(kind) }

  var body: some View {
    ZStack(alignment: .topLeading) {
      Color(light: paint.fieldLight, dark: paint.fieldDark)
      ornament
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        .padding(Spacing.lg)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: Spacing.sm) {
        HStack(spacing: Spacing.sm) {
          ProviderMark(org: release.org, logoURL: release.logoURL, size: 36, isDecorative: true)
          Text(release.org)
            .font(.inter(13, .semibold, relativeTo: .footnote))
            .foregroundStyle(ink.opacity(0.82))
            .lineLimit(1)
        }
        Text(release.family)
          .font(.headline(28, .semibold, relativeTo: .title))
          .tracking(-0.4)
          .foregroundStyle(ink)
          .lineLimit(3)
          .fixedSize(horizontal: false, vertical: true)
        FlowLayout(spacing: Spacing.sm, lineSpacing: Spacing.xs) {
          Text(TodayFormat.dayTitle(release.date, lang: lang) ?? release.date)
            .font(.inter(13, relativeTo: .footnote))
            .foregroundStyle(ink.opacity(0.72))
          bannerChip(release.kind.label)
          if let reasoning = release.reasoning {
            bannerChip(reasoning.label).accessibilityIdentifier("model-reasoning")
          }
        }
      }
      .padding(Spacing.lg)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
    }
    .frame(minHeight: 168)
    .clipShape(RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: Radius.card, style: .continuous)
        .strokeBorder(ink.opacity(0.12), lineWidth: 0.5)
    }
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
    .accessibilityIdentifier("model-banner")
  }

  private var ink: Color { Color(light: paint.inkLight, dark: paint.inkDark) }
  private var accent: Color { Color(light: paint.accentLight, dark: paint.accentDark) }

  private func bannerChip(_ text: String) -> some View {
    Text(text)
      .font(.inter(12, .semibold, relativeTo: .caption))
      .foregroundStyle(ink)
      .lineLimit(1)
      .padding(.horizontal, 8)
      .padding(.vertical, 3)
      .background(ink.opacity(0.12), in: Capsule())
  }

  @ViewBuilder private var ornament: some View {
    switch kind {
    case .openai:
      VStack(spacing: 8) {
        Capsule().fill(accent).frame(width: 72, height: 2)
        Capsule().fill(accent.opacity(0.45)).frame(width: 48, height: 2)
      }
    case .anthropic:
      RoundedRectangle(cornerRadius: 3, style: .continuous)
        .fill(accent)
        .frame(width: 8, height: 72)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, -Spacing.lg)
    case .google:
      HStack(spacing: 6) {
        dot("#4285f4")
        dot("#ea4335")
        dot("#fbbc04")
        dot("#34a853")
      }
    case .meta:
      Circle().stroke(accent, lineWidth: 3).frame(width: 28, height: 28)
        .overlay(alignment: .trailing) {
          Circle().stroke(accent.opacity(0.7), lineWidth: 3).frame(width: 28, height: 28).offset(x: 16)
        }
        .frame(width: 44, height: 28)
    case .xai:
      Rectangle()
        .fill(accent)
        .frame(width: 3, height: 64)
        .rotationEffect(.degrees(28))
    case .deepseek:
      Circle().stroke(accent, lineWidth: 3).frame(width: 54, height: 54)
        .overlay { Circle().fill(accent).frame(width: 8, height: 8) }
    case .qwen:
      Circle().stroke(accent, lineWidth: 3).frame(width: 46, height: 46)
        .overlay { Circle().stroke(accent.opacity(0.5), lineWidth: 2).frame(width: 24, height: 24) }
    case .mistral:
      HStack(alignment: .bottom, spacing: 5) {
        RoundedRectangle(cornerRadius: 2).fill(accent).frame(width: 8, height: 28)
        RoundedRectangle(cornerRadius: 2).fill(accent).frame(width: 8, height: 44)
        RoundedRectangle(cornerRadius: 2).fill(accent).frame(width: 8, height: 34)
      }
    case .moonshot:
      HStack(spacing: 5) {
        ForEach(0..<5, id: \.self) { index in
          Circle().fill(accent.opacity(index == 2 ? 1 : 0.45)).frame(width: 7, height: 7)
        }
      }
    case .zai:
      Triangle().fill(accent).frame(width: 36, height: 32)
    case .minimax:
      Capsule().fill(accent).frame(width: 64, height: 8)
    case .bytedance:
      RoundedRectangle(cornerRadius: 2, style: .continuous)
        .fill(accent)
        .frame(width: 6, height: 64)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.leading, -Spacing.lg)
    case .cohere:
      Circle().stroke(accent, lineWidth: 3).frame(width: 26, height: 26)
        .overlay(alignment: .bottomTrailing) {
          Circle().stroke(accent.opacity(0.65), lineWidth: 3).frame(width: 26, height: 26).offset(x: 10, y: 10)
        }
        .frame(width: 36, height: 36)
    case .stability:
      VStack(spacing: 5) {
        HStack(spacing: 5) { square; square }
        HStack(spacing: 5) { square; square }
      }
    case .neutral:
      EmptyView()
    }
  }

  private func dot(_ hex: String) -> some View {
    Circle().fill(Color(light: hex, dark: hex)).frame(width: 10, height: 10)
  }

  private var square: some View {
    RoundedRectangle(cornerRadius: 2, style: .continuous)
      .stroke(accent, lineWidth: 2)
      .frame(width: 14, height: 14)
  }
}

/// A small upward triangle. Used only as the Z.ai banner mark.
private struct Triangle: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.midX, y: rect.minY))
    path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
    path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY))
    path.closeSubpath()
    return path
  }
}

private struct LabPaint {
  var fieldLight: String
  var fieldDark: String
  var inkLight: String
  var inkDark: String
  var accentLight: String
  var accentDark: String

  static func of(_ kind: LabBannerKind) -> LabPaint {
    switch kind {
    case .openai:
      return LabPaint(fieldLight: "#111111", fieldDark: "#0c0c0c", inkLight: "#f7f7f5", inkDark: "#f7f7f5", accentLight: "#ffffff", accentDark: "#ffffff")
    case .anthropic:
      return LabPaint(fieldLight: "#f3eee6", fieldDark: "#2a241f", inkLight: "#1f1a16", inkDark: "#f6f1ea", accentLight: "#c96442", accentDark: "#e08a6a")
    case .google:
      return LabPaint(fieldLight: "#ffffff", fieldDark: "#1c1c1e", inkLight: "#202124", inkDark: "#f1f3f4", accentLight: "#4285f4", accentDark: "#8ab4f8")
    case .meta:
      return LabPaint(fieldLight: "#0668e1", fieldDark: "#0557bc", inkLight: "#ffffff", inkDark: "#ffffff", accentLight: "#ffffff", accentDark: "#ffffff")
    case .xai:
      return LabPaint(fieldLight: "#0a0a0a", fieldDark: "#0a0a0a", inkLight: "#fafafa", inkDark: "#fafafa", accentLight: "#ffffff", accentDark: "#ffffff")
    case .deepseek:
      return LabPaint(fieldLight: "#0c2340", fieldDark: "#08182e", inkLight: "#e7f0ff", inkDark: "#e7f0ff", accentLight: "#4c9dff", accentDark: "#7cb6ff")
    case .qwen:
      return LabPaint(fieldLight: "#4c3fe0", fieldDark: "#3a2eb8", inkLight: "#f4f2ff", inkDark: "#f4f2ff", accentLight: "#d9d4ff", accentDark: "#d9d4ff")
    case .mistral:
      return LabPaint(fieldLight: "#fff4ea", fieldDark: "#2b2118", inkLight: "#1c140f", inkDark: "#fff6ee", accentLight: "#f54e00", accentDark: "#ff7a3c")
    case .moonshot:
      return LabPaint(fieldLight: "#12182b", fieldDark: "#0e1424", inkLight: "#eef1ff", inkDark: "#eef1ff", accentLight: "#9aa6ff", accentDark: "#b7c0ff")
    case .zai:
      return LabPaint(fieldLight: "#07181c", fieldDark: "#061316", inkLight: "#e7fffb", inkDark: "#e7fffb", accentLight: "#2ee6c7", accentDark: "#5eefd6")
    case .minimax:
      return LabPaint(fieldLight: "#2a1220", fieldDark: "#220e1a", inkLight: "#ffe8f2", inkDark: "#ffe8f2", accentLight: "#ff4d8d", accentDark: "#ff7eab")
    case .bytedance:
      return LabPaint(fieldLight: "#121212", fieldDark: "#101010", inkLight: "#f7f7f7", inkDark: "#f7f7f7", accentLight: "#3de0c5", accentDark: "#6eecd6")
    case .cohere:
      return LabPaint(fieldLight: "#1b1030", fieldDark: "#150c26", inkLight: "#f6eeff", inkDark: "#f6eeff", accentLight: "#d2a8ff", accentDark: "#e0c2ff")
    case .stability:
      return LabPaint(fieldLight: "#17140c", fieldDark: "#14110a", inkLight: "#fff8ea", inkDark: "#fff8ea", accentLight: "#f0c36a", accentDark: "#f5d48f")
    case .neutral:
      return LabPaint(fieldLight: "#f4f4f5", fieldDark: "#1c1c1e", inkLight: "#18181b", inkDark: "#fafafa", accentLight: "#71717a", accentDark: "#a1a1aa")
    }
  }
}
