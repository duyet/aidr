import AIDRKit
import ClerkKit
import SwiftUI

/// Settings > Privacy: the usage switch, the policy, and Delete account for a
/// signed-in reader (App Store guideline 5.1.1(v)). Signed out there is no
/// account to delete.
struct PrivacySettingsScreen: View {
  @Environment(ReaderPrefsStore.self) private var prefsStore
  @AppStorage(AnalyticsClient.enabledKey) private var shareUsage = true

  private var lang: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      // On by default; off stops sending, drops the queue and deletes the random id (`AnalyticsClient`).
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
          "Gửi những lượt đếm như mở ứng dụng, mở tin, chia sẻ. Không gửi tên, email, nội dung hay vị trí, và không liên kết với tài khoản. Tắt đi sẽ xóa mã ẩn danh trên máy này.",
          "Sends counts like app opens, stories opened and shares. No name, email, content or location, and nothing tied to an account. Turning it off deletes this phone's anonymous id."))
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

      if Clerk.shared.user != nil {
        DeleteAccountSection(lang: lang)
      }
    }
    .modifier(SettingsPage(title: lang.pick("Quyền riêng tư", "Privacy"), done: lang.pick("Xong", "Done")))
  }
}
