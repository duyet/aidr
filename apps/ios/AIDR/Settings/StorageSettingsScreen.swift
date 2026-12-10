import AIDRKit
import SwiftUI

/// Settings > Stored content: what is saved for offline reading, and Clear cache.
struct StorageSettingsScreen: View {
  let model: SettingsModel

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var confirmingClear = false

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      contentSection
      clearSection
    }
    .modifier(SettingsPage(title: t("Nội dung đã lưu", "Stored content"), done: t("Xong", "Done")))
    .task { await model.refreshStorage() }
  }

  private var contentSection: some View {
    Section {
      LabeledContent(t("Dung lượng", "Size")) {
        Text(model.storedSize)
          .font(.inter(14, relativeTo: .callout))
          .foregroundStyle(Palette.mutedForeground)
      }
      .accessibilityIdentifier("settings-cache-size")

      LabeledContent(t("Kiểm tra lần cuối", "Last checked")) {
        lastCheckedAge
      }
      .accessibilityIdentifier("settings-cache-checked")

      if let inventory = model.inventory {
        savedRow(t("3 ngày gần nhất", "Last 3 days"), inventory.hasFeed ? t("Đã lưu", "Saved") : t("Chưa có", "None"))
          .accessibilityIdentifier("settings-cache-feed")
        savedRow(t("Bài viết", "Stories"), "\(inventory.stories)")
          .accessibilityIdentifier("settings-cache-stories")
        savedRow(t("Ngày", "Days"), "\(inventory.days)")
        savedRow(t("Tuần", "Weeks"), "\(inventory.weeks)")
        savedRow(t("Tháng", "Months"), "\(inventory.months)")
      }
    } footer: {
      SettingsFootnote(text: t(
        "Bản tin và bài viết lưu trên iPhone để đọc khi không có mạng. Ứng dụng tải lại khi cần.",
        "Editions and stories saved on this iPhone for offline reading. The app downloads them again when needed."))
    }
    .listRowBackground(Palette.muted)
  }

  /// No footer: the dialog says what happens.
  private var clearSection: some View {
    Section {
      Button(t("Xóa bộ nhớ đệm", "Clear cache"), role: .destructive) { confirmingClear = true }
        .accessibilityIdentifier("settings-cache-clear")
        .confirmationDialog(
          t("Xóa nội dung đã lưu?", "Clear stored content?"), isPresented: $confirmingClear, titleVisibility: .visible
        ) {
          Button(t("Xóa bộ nhớ đệm", "Clear cache"), role: .destructive) {
            Task { await model.clearStorage() }
          }
          .accessibilityIdentifier("settings-cache-clear-confirm")
          Button(t("Hủy", "Cancel"), role: .cancel) {}
        } message: {
          Text(t("Bản tin và bài viết đã lưu sẽ bị xóa và tải lại lần sau bạn mở ứng dụng.", "Saved editions and stories are removed and download again the next time you open the app."))
        }
    }
    .listRowBackground(Palette.muted)
  }

  private func savedRow(_ title: String, _ value: String) -> some View {
    LabeledContent(title) {
      Text(value)
        .font(.inter(14, relativeTo: .callout))
        .foregroundStyle(Palette.mutedForeground)
    }
  }

  /// When the server last confirmed the saved feed, counted afresh every minute.
  private var lastCheckedAge: some View {
    TimelineView(.everyMinute) { context in
      Text(model.lastChecked.map { FreshnessLabel.age(of: $0, lang: shown, now: context.date) } ?? t("Chưa có", "Never"))
        .font(.inter(14, relativeTo: .callout))
        .foregroundStyle(Palette.mutedForeground)
    }
  }

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}
