import AIDRKit
import SwiftUI

/// Settings > About AI;DR: links, the credit for the source marks, Suggest a story and the version.
struct AboutSettingsScreen: View {

  @Environment(ReaderPrefsStore.self) private var prefsStore
  @State private var contributing = false

  private var shown: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      Section {
        linkRow(t("Giới thiệu aidr.today", "About aidr.today"), "https://aidr.today/about?lang=\(shown.rawValue)")
        linkRow(t("Hỗ trợ", "Support"), "https://aidr.today/support")
        linkRow("Telegram", shown == .vi ? "https://t.me/aihomnay" : "https://t.me/aidr_today")
      } footer: {
        VStack(alignment: .leading, spacing: Spacing.sm) {
          SettingsFootnote(text: t(
            "Tóm tắt và bản dịch do AI viết từ nguồn công khai và có thể sai. Mỗi tin đều có liên kết tới bài gốc.",
            "Summaries and translations are written by AI from public sources and can be wrong. Every story links to the original."))
          SettingsFootnote(text: markCredit)
            .accessibilityIdentifier("settings-mark-credits")
        }
      }
      .listRowBackground(Palette.muted)

      Section {
        Button { contributing = true } label: {
          HStack {
            Text(t("Gợi ý tin", "Suggest a story"))
            Spacer()
          }
          .contentShape(Rectangle())
        }
        .foregroundStyle(Palette.foreground)
        .accessibilityIdentifier("settings-suggest")
      } footer: {
        SettingsFootnote(text: t("Mở aidr.today để đăng nhập và gửi.", "Opens aidr.today, where you sign in to send it."))
      }
      .listRowBackground(Palette.muted)

      Section {
        LabeledContent(t("Phiên bản", "Version")) {
          Text(versionString)
            .font(.mono(13))
            .foregroundStyle(Palette.mutedForeground)
        }
        .accessibilityIdentifier("settings-version")
      } footer: {
        SettingsBrandMark()
      }
      .listRowBackground(Palette.muted)
    }
    // Presented from the Form, not from a Section: a modifier on a Section lands on its rows.
    .sheet(isPresented: $contributing) { ContributeSheet(lang: shown) }
    .modifier(SettingsPage(title: t("Về AI;DR", "About AI;DR"), done: t("Xong", "Done")))
  }

  private func linkRow(_ title: String, _ url: String) -> some View {
    Link(destination: URL(string: url)!) {
      HStack {
        Text(title)
        Spacer()
        Image(systemName: "arrow.up.right")
          .font(.system(size: 12, weight: .semibold))
          .foregroundStyle(Palette.mutedForeground)
          .accessibilityHidden(true)
      }
    }
    .foregroundStyle(Palette.foreground)
  }

  /// Each publisher's icon belongs to its owner; the app shows it only to say where a story comes from.
  private var markCredit: String {
    let names = SourceMarks.credits.joined(separator: ", ")
    return t(
      "Biểu tượng nguồn thuộc về chủ sở hữu và chỉ dùng để cho biết tin đến từ đâu: \(names). Chủ sở hữu muốn gỡ biểu tượng, hãy liên hệ qua trang Hỗ trợ.",
      "Source icons belong to their owners and are shown only to say where a story comes from: \(names). Owners can ask us to remove one through Support.")
  }

  private var versionString: String {
    let info = Bundle.main.infoDictionary
    let version = info?["CFBundleShortVersionString"] as? String ?? "0"
    let build = info?["CFBundleVersion"] as? String ?? "0"
    return "\(version) (\(build))"
  }

  private func t(_ vi: String, _ en: String) -> String { shown.pick(vi, en) }
}
