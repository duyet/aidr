import AIDRKit
import SwiftUI

/// The Models page's own filter: what the server narrows the listing to. A change applies at once and is kept per device.
/// Model terms (Flagship, Upstream, Open Weight, K, M and B) stay English in both languages; the rest follows `lang`.
struct ModelFilterSheet: View {
  @Binding var filter: ModelFilter
  let facets: ModelFacets?
  let lang: Lang

  @Environment(\.dismiss) private var dismiss
  @State private var allLabs = false

  private static let labsShown = 12

  private var labs: [ModelLab] { facets?.labs ?? [] }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.xl) {
        header
        section(t("Bản phát hành", "Releases")) { tier }
        if !labs.isEmpty || !filter.labs.isEmpty { labsSection }
        section(t("Trọng số", "Weights")) { weights }
        section(t("Loại", "Kind")) {
          choices(ModelFilter.TaskKind.allCases, selected: filter.taskKind, id: "kind", title: \.label) {
            filter.taskKind = $0
          }
        }
        if facets?.offersContext ?? false {
          section(t("Ngữ cảnh", "Context window")) {
            choices(ModelFilter.Context.allCases, selected: filter.context, id: "context", title: \.label) { filter.context = $0 }
          }
        }
        section(t("Tham số", "Parameters")) {
          choices(ModelFilter.Size.allCases, selected: filter.size, id: "size", title: \.label) { filter.size = $0 }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.lg)
      .padding(.bottom, Spacing.xl)
    }
    .presentationDetents([.medium, .large])
    .presentationDragIndicator(.visible)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("models-filter-sheet")
  }

  private var header: some View {
    HStack(alignment: .center, spacing: Spacing.md) {
      Text(t("Lọc model", "Filter models"))
        .font(.inter(20, .semibold, relativeTo: .title3))
        .foregroundStyle(Palette.foreground)
        .lineLimit(1)
        .minimumScaleFactor(0.5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityAddTraits(.isHeader)
      Button(t("Đặt lại", "Reset")) { withAnimation(Motion.spring) { filter = .unfiltered } }
        .font(.inter(15, .semibold, relativeTo: .body))
        .foregroundStyle(filter.isDefault ? Palette.mutedForeground : Palette.accent)
        .disabled(filter.isDefault)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityIdentifier("models-filter-reset")
      Button(t("Xong", "Done")) { dismiss() }
        .font(.inter(16, .semibold, relativeTo: .body))
        .foregroundStyle(Palette.accent)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
        .accessibilityIdentifier("models-filter-done")
    }
  }

  private var tier: some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      HStack(spacing: Spacing.xs) {
        ForEach(ModelFilter.Tier.allCases, id: \.self) { option in
          let on = filter.tier == option
          Button { filter.tier = option } label: {
            Text(option.label)
              .font(.inter(14, .medium, relativeTo: .subheadline))
              .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
              .lineLimit(1)
              .minimumScaleFactor(0.8)
              .frame(maxWidth: .infinity, minHeight: 44)
              .background(on ? Palette.primary : Color.clear, in: Capsule())
              .contentShape(Capsule())
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(on ? .isSelected : [])
          .accessibilityIdentifier("models-filter-tier-\(option.rawValue)")
        }
      }
      .padding(Spacing.xs)
      .background(Palette.muted, in: Capsule())
      Text(tierCaption)
        .font(.inter(12.5, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
    }
  }

  private var tierCaption: String {
    switch filter.tier {
    case .all: t("Mọi bản phát hành.", "Every release.")
    case .upstream:
      t(
        "Bản gốc do chính lab huấn luyện, không phải bản tinh chỉnh hay đóng gói lại.",
        "Original releases from the lab that trained them, not fine-tunes or repackages.")
    case .flagship: t("Dòng model mạnh nhất của mỗi lab.", "Each lab's top model line.")
    }
  }

  private var labsSection: some View {
    let all = filter.labChoices(labs).sorted { $0.count != $1.count ? $0.count > $1.count : $0.name < $1.name }
    let top = Set(all.prefix(Self.labsShown).map(\.key)).union(filter.labs)
    let shown = allLabs ? all : all.filter { top.contains($0.key) }
    return section(t("Lab", "Labs")) {
      VStack(alignment: .leading, spacing: 0) {
        FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
          ForEach(shown) { lab in
            chip(
              lab.name, count: lab.count, mark: lab.name, logo: lab.logoURL,
              on: filter.labs.contains(lab.key), id: "models-filter-lab-\(lab.key)"
            ) {
              filter = filter.toggling(lab: lab.key)
            }
          }
        }
        if all.count > Self.labsShown {
          Button {
            withAnimation(Motion.spring) { allLabs.toggle() }
          } label: {
            HStack(spacing: 6) {
              Text(allLabs ? t("Thu gọn", "Show fewer") : t("Xem cả \(all.count) lab", "Show all \(all.count) labs"))
                .font(.inter(13.5, .medium, relativeTo: .footnote))
              Image(systemName: "chevron.down")
                .font(.system(size: 11, weight: .semibold))
                .rotationEffect(.degrees(allLabs ? 180 : 0))
                .accessibilityHidden(true)
            }
            .foregroundStyle(Palette.accent)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityIdentifier("models-filter-labs-more")
        }
      }
    }
  }

  private var weights: some View {
    let options: [(ModelFilter.Weights, String)] = [
      (.any, t("Tất cả", "Any")), (.open, "Open Weight"), (.closed, "Closed"),
    ]
    return HStack(spacing: Spacing.xs) {
      ForEach(options, id: \.0) { option, title in
        let on = filter.weights == option
        Button { filter.weights = option } label: {
          Text(title)
            .font(.inter(14, .medium, relativeTo: .subheadline))
            .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(on ? Palette.primary : Color.clear, in: Capsule())
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
        .accessibilityIdentifier("models-filter-weights-\(option.rawValue)")
      }
    }
    .padding(Spacing.xs)
    .background(Palette.muted, in: Capsule())
  }

  private func choices<Option: RawRepresentable & Hashable>(
    _ options: [Option], selected: Option, id: String, title: KeyPath<Option, String>, pick: @escaping (Option) -> Void
  ) -> some View where Option.RawValue == String {
    FlowLayout(spacing: Spacing.sm, lineSpacing: 0) {
      ForEach(options, id: \.self) { option in
        let isAny = option.rawValue == "any"
        chip(isAny ? t("Tất cả", "Any") : option[keyPath: title], count: nil, on: option == selected, id: "models-filter-\(id)-\(option.rawValue)") {
          pick(option)
        }
      }
    }
  }

  private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      Text(title)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
        .accessibilityAddTraits(.isHeader)
      content()
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func chip(
    _ title: String,
    count: Int?,
    mark: String? = nil,
    logo: URL? = nil,
    on: Bool,
    id: String,
    change: @escaping () -> Void
  ) -> some View {
    Button {
      withAnimation(Motion.spring) { change() }
    } label: {
      HStack(spacing: 6) {
        if let mark {
          ProviderMark(org: mark, logoURL: logo, size: 18, isDecorative: true)
        }
        Text(title)
          .font(.inter(14, .medium, relativeTo: .subheadline))
          .foregroundStyle(on ? Palette.primaryForeground : Palette.foreground)
        if let count, count > 0 {
          Text(String(count))
            .font(.inter(12, relativeTo: .caption))
            .foregroundStyle(on ? Palette.primaryForeground : Palette.mutedForeground)
        }
      }
      .lineLimit(1)
      .padding(.horizontal, 12)
      .frame(minHeight: 36)
      .background(on ? Palette.primary : Palette.muted, in: Capsule())
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(on ? .isSelected : [])
    .accessibilityIdentifier(id)
  }
}

/// The sliders button that opens the filter, wearing the number of filters set. On the Models page and in Compare.
struct ModelFilterButton: View {
  let count: Int
  let lang: Lang
  var identifier = "models-filter-button"
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: "slider.horizontal.3")
        .overlay(alignment: .topTrailing) {
          if count > 0 {
            Text(String(count))
              .font(.system(size: 10, weight: .bold))
              .foregroundStyle(Palette.signalInk)
              .frame(minWidth: 14, minHeight: 14)
              .background(Palette.signal, in: Capsule())
              .offset(x: 7, y: -5)
              .accessibilityHidden(true)
          }
        }
    }
    .accessibilityLabel(lang.pick("Lọc model", "Filter models"))
    .accessibilityValue(count == 0 ? "" : lang.pick("\(count) đang bật", "\(count) on"))
    .accessibilityIdentifier(identifier)
  }
}
