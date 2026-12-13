import AIDRKit
import SwiftUI

/// Compare, from a release: pick another model of the loaded history, then read
/// the two side by side (`ModelComparison`): every spec, then every benchmark
/// either card states. A value a source did not state reads "Not published".
struct ModelCompareSheet: View {
  let page: ModelReleasesPage
  let release: ModelRelease
  let lang: Lang
  /// The model of this release on the left: its first, or the size the reader picked.
  @State private var baseKey: String
  @State private var otherKey: String?
  @Environment(\.dismiss) private var dismiss

  init(page: ModelReleasesPage, release: ModelRelease, lang: Lang) {
    self.page = page
    self.release = release
    self.lang = lang
    _baseKey = State(initialValue: release.models.first?.key ?? "")
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
  private var base: ReleasedModel? { release.models.first { $0.key == baseKey } }
  private var choices: [ListedModel] { page.models(except: baseKey) }

  var body: some View {
    NavigationStack {
      picker
        .background(Palette.background)
        .navigationTitle(t("So sánh với", "Compare with"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button(t("Xong", "Done")) { dismiss() }
              .accessibilityIdentifier("compare-done")
          }
        }
        .navigationDestination(item: $otherKey) { key in
          if let base, let other = choices.first(where: { $0.id == key }) {
            ModelCompareTable(left: ListedModel(model: base, org: release.org, logoURL: release.logoURL), right: other, lang: lang) { dismiss() }
          }
        }
    }
    .presentationDetents([.large])
  }

  @ViewBuilder private var picker: some View {
    if choices.isEmpty {
      ContentUnavailableView {
        Label(t("Chưa có model nào khác", "No other model yet"), systemImage: "cube.transparent")
      } description: {
        Text(t("Danh sách đã tải chỉ có model này.", "This is the only model in the list you loaded."))
      }
      .accessibilityIdentifier("compare-empty")
    } else {
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if release.models.count > 1 {
            HStack(spacing: Spacing.sm) {
              Text(t("Bản của \(release.family)", "\(release.family) size"))
                .font(.inter(14, relativeTo: .subheadline))
                .foregroundStyle(Palette.mutedForeground)
              Spacer(minLength: Spacing.sm)
              Picker(t("Bản", "Size"), selection: $baseKey) {
                ForEach(release.models) { model in
                  Text(model.name).tag(model.key)
                }
              }
              .pickerStyle(.menu)
              .tint(Palette.foreground)
              .accessibilityIdentifier("compare-base")
            }
            .frame(minHeight: 44)
            Divider()
          }
          ForEach(choices) { choice in
            Button { otherKey = choice.id } label: {
              HStack(spacing: Spacing.md) {
                ProviderMark(org: choice.org, logoURL: choice.logoURL, size: 32, isDecorative: true)
                VStack(alignment: .leading, spacing: 1) {
                  Text(choice.model.name)
                    .font(.inter(16, .semibold, relativeTo: .body))
                    .foregroundStyle(Palette.foreground)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                  Text(choice.org)
                    .font(.inter(12.5, relativeTo: .caption))
                    .foregroundStyle(Palette.mutedForeground)
                    .lineLimit(1)
                }
                Spacer(minLength: Spacing.sm)
                Image(systemName: "chevron.right")
                  .font(.system(size: 12, weight: .semibold))
                  .foregroundStyle(Palette.quietForeground)
                  .accessibilityHidden(true)
              }
              .frame(minHeight: 52)
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("compare-pick-\(choice.id)")
          }
        }
        .padding(.horizontal, Spacing.lg)
        .padding(.vertical, Spacing.sm)
      }
    }
  }
}

/// Two models, a column each, row by row.
private struct ModelCompareTable: View {
  let left: ListedModel
  let right: ListedModel
  let lang: Lang
  let done: () -> Void

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    let comparison = ModelComparison(left.model, right.model, lang: lang)
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.xl) {
        HStack(alignment: .top, spacing: Spacing.md) {
          side(left)
          side(right)
        }
        .accessibilityIdentifier("compare-table")
        section(t("Thông số", "Specs"), comparison.specs)
        if comparison.benchmarks.isEmpty {
          VStack(alignment: .leading, spacing: Spacing.sm) {
            ModelSectionTitle(text: "Benchmark")
            Text(t(
              "Thẻ của cả hai model đều chưa công bố kết quả benchmark.",
              "Neither model card publishes benchmark results yet."))
              .font(.inter(14, relativeTo: .subheadline))
              .foregroundStyle(Palette.mutedForeground)
              .fixedSize(horizontal: false, vertical: true)
              .accessibilityIdentifier("compare-benchmarks-empty")
          }
        } else {
          section("Benchmark", comparison.benchmarks)
        }
        ModelFootnote(text: t(
          "Chỉ gồm số liệu do trang niêm yết và thẻ model công bố. Hai model có thể đo theo cách khác nhau.",
          "Only what each listing and model card states. The two may have been measured differently."))
      }
      .padding(.horizontal, Spacing.lg)
      .padding(.top, Spacing.md)
      .padding(.bottom, Spacing.xxl)
    }
    .background(Palette.background)
    .navigationTitle(t("So sánh", "Compare"))
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button(t("Xong", "Done"), action: done)
          .accessibilityIdentifier("compare-done")
      }
    }
  }

  private func side(_ listed: ListedModel) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      ProviderMark(org: listed.org, logoURL: listed.logoURL, size: 32, isDecorative: true)
      Text(listed.model.name)
        .font(.inter(15, .semibold, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
        .fixedSize(horizontal: false, vertical: true)
      Text(listed.org)
        .font(.inter(12.5, relativeTo: .caption))
        .foregroundStyle(Palette.mutedForeground)
        .lineLimit(1)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }

  private func section(_ title: String, _ rows: [ModelComparison.Row]) -> some View {
    VStack(alignment: .leading, spacing: Spacing.sm) {
      ModelSectionTitle(text: title)
      VStack(alignment: .leading, spacing: 0) {
        ForEach(rows) { row in
          if row.id != rows.first?.id { Divider() }
          VStack(alignment: .leading, spacing: Spacing.xs) {
            Text(row.label)
              .font(.inter(12.5, relativeTo: .caption))
              .foregroundStyle(Palette.mutedForeground)
            HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
              cell(row.left)
              cell(row.right)
            }
          }
          .padding(.vertical, 10)
          .accessibilityElement(children: .combine)
          .accessibilityIdentifier("compare-row-\(row.id)")
        }
      }
      .padding(.horizontal, Spacing.lg)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.card, style: .continuous))
    }
  }

  private func cell(_ value: String?) -> some View {
    Text(value ?? ModelSpecFormat.notPublished(lang))
      .font(.inter(15, value == nil ? .regular : .semibold, relativeTo: .subheadline))
      .foregroundStyle(value == nil ? Palette.quietForeground : Palette.foreground)
      .frame(maxWidth: .infinity, alignment: .leading)
      .fixedSize(horizontal: false, vertical: true)
  }
}
