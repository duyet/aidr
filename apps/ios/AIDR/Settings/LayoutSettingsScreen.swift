import AIDRKit
import SwiftUI

struct LayoutSettingsScreen: View {
  @Bindable var store: ReaderPrefsStore

  private var lang: Lang { store.prefs.language.resolve() }

  var body: some View {
    Form {
      storyList
      digest
      summaries
      bilingual
    }
    .modifier(SettingsPage(title: t("Bố cục", "Layout"), done: t("Xong", "Done")))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  private var storyList: some View {
    Section {
      Picker(t("Bố cục", "Layout"), selection: $store.prefs.layout) {
        Text(t("Gọn", "Compact")).tag(ReaderLayout.compact)
        Text(t("Thoáng", "Comfortable")).tag(ReaderLayout.comfortable)
        Text(t("Báo", "Newspaper")).tag(ReaderLayout.newspaper)
      }
      .pickerStyle(.segmented)
      .labelsHidden()
      .accessibilityIdentifier("settings-layout")
    } header: {
      SettingsHeader(text: t("Danh sách tin", "Story list"), lang: lang)
    } footer: {
      SettingsFootnote(text: t(
        "Gọn cho nhiều tin hơn trên một màn hình. Thoáng cho mỗi tin nhiều chỗ hơn. Báo dùng dòng kẻ, không dùng thẻ.",
        "Compact fits more stories on a screen. Comfortable gives each one more room. Newspaper draws ruled rows, not cards."))
    }
    .listRowBackground(Palette.muted)
  }

  private var digest: some View {
    Section {
      Picker(t("Số tin trong AI;DR", "Stories in the digest"), selection: $store.prefs.digestCount) {
        ForEach(ReaderPrefs.digestCounts, id: \.self) { Text("\($0)").tag($0) }
      }
      .pickerStyle(.menu)
      .accessibilityIdentifier("settings-digest-count")
    } header: {
      SettingsHeader(text: t("AI;DR", "AI;DR digest"), lang: lang)
    } footer: {
      SettingsFootnote(text: t("AI;DR là danh sách ngắn ở đầu tab Hôm nay.", "The digest is the short list at the top of Today."))
    }
    .listRowBackground(Palette.muted)
  }

  private var summaries: some View {
    Section {
      Toggle(t("Tóm tắt", "Summaries"), isOn: $store.prefs.summaries)
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-summaries")
      Picker(t("Độ dài", "Length"), selection: $store.prefs.summaryLength) {
        Text(t("Rất ngắn", "Very short")).tag(ReaderSummaryLength.veryShort)
        Text(t("Ngắn", "Short")).tag(ReaderSummaryLength.short)
        Text(t("Vừa", "Medium")).tag(ReaderSummaryLength.medium)
      }
      .accessibilityIdentifier("settings-summary-length")
    } footer: {
      SettingsFootnote(text: t(
        "Rất ngắn là một câu. Ngắn là thẻ hiện tại. Vừa là bản dài hơn trên trang tin. Thiếu bản nào thì hiện bản ngắn.",
        "Very short is one sentence. Short is today's card. Medium is the longer text on the story. A missing version shows the short one."))
    }
    .listRowBackground(Palette.muted)
  }

  private var bilingual: some View {
    Section {
      Toggle(t("Hai ngôn ngữ", "Both languages"), isOn: $store.prefs.bilingual)
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-bilingual")
    } footer: {
      SettingsFootnote(text: t(
        "Hiện mỗi tin bằng cả tiếng Việt và tiếng Anh, ngôn ngữ của bạn ở trên.",
        "Shows each story in Vietnamese and English, your language first."))
    }
    .listRowBackground(Palette.muted)
  }
}
