import AIDRKit
import ClerkKit
import SwiftUI

struct PrivacySettingsScreen: View {
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @AppStorage(AnalyticsClient.enabledKey) private var shareUsage = true

  private var lang: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      Section {
        Toggle(isOn: Binding(get: { shareUsage }, set: { on in
          shareUsage = on
          AnalyticsClient.shared.setEnabled(on)
        })) {
          Text(lang.pick("Chia sẻ số liệu sử dụng ẩn danh", "Share anonymous usage"))
        }
        .tint(Palette.accent)
        .accessibilityIdentifier("settings-analytics-toggle")
      } footer: {
        SettingsFootnote(text: lang.pick(
          "Gửi những lượt đếm như mở ứng dụng, mở tin, chia sẻ, và mỗi ngày một lần mã của tin bạn mở, chỉ để đếm. Không gửi tên, email, nội dung hay vị trí, và không liên kết với tài khoản. Tắt đi sẽ xóa mã ẩn danh trên \(DeviceName.viThis) và dừng cả hai.",
          "Sends counts like app opens, stories opened and shares, and once a day the id of a story you open, as a count only. No name, email, content or location, and nothing tied to an account. Turning it off deletes \(DeviceName.enThis)'s anonymous id and stops both."))
      }
      .listRowBackground(Palette.muted)

      Section {
        Link(destination: URL(string: "https://aidr.today/privacy?lang=\(lang.rawValue)")!) {
          HStack {
            Text(lang.pick("Chính sách quyền riêng tư", "Privacy policy"))
            Spacer()
            Image(systemName: "arrow.up.right")
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityHidden(true)
          }
        }
        .foregroundStyle(Palette.foreground)
        .accessibilityIdentifier("settings-privacy-policy")
      } footer: {
        SettingsFootnote(text: lang.pick(
          "Ảnh của tin tải từ trang của nhà xuất bản, nơi thấy địa chỉ IP của bạn như mọi trang web. Ảnh nhỏ trong danh sách được yêu cầu qua aidr.today.",
          "Story pictures load from the publisher's site, which sees your IP address like any website. Small list thumbnails are requested through aidr.today."))
      }
      .listRowBackground(Palette.muted)

      StoryAgentDataSection(lang: lang)

      if Clerk.shared.user != nil {
        DeleteAccountSection(lang: lang)
      }
    }
    .task(id: Clerk.shared.user?.id) { await StoryAgent.stored.check(Clerk.shared.user?.id) }
    .modifier(SettingsPage(title: lang.pick("Quyền riêng tư", "Privacy"), done: lang.pick("Xong", "Done")))
  }
}
