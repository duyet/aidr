import AIDRKit
import SwiftUI

/// Two things iPhone only lets the reader set up by hand: the widgets, and AI;DR in the share menu.
struct WidgetsSharingScreen: View {
  @Environment(ReaderPrefsStore.self) private var prefsStore

  private var lang: Lang { prefsStore.prefs.language.resolve() }

  var body: some View {
    Form {
      SettingsGroup(
        header: t("Màn hình chính", "Home Screen"),
        footer: t(
          "Để đổi bố cục, nội dung hoặc màu, chạm giữ widget rồi chọn sửa widget.",
          "To change the layout, the content or the color, touch and hold the widget, then edit it.")
      ) {
        step(1, t("Chạm giữ một chỗ trống trên Màn hình chính.", "Touch and hold an empty spot on the Home Screen."))
        step(2, t("Chạm Sửa ở góc trên, rồi Thêm tiện ích.", "Tap Edit in the top corner, then Add Widget."))
        step(3, t("Tìm AI;DR, vuốt để chọn cỡ, rồi thêm.", "Search for AI;DR, swipe to pick a size, then add it."))
      }
      SettingsGroup(header: t("Màn hình khóa", "Lock Screen")) {
        step(1, t("Chạm giữ Màn hình khóa, rồi chạm Tùy chỉnh.", "Touch and hold the Lock Screen, then tap Customize."))
        step(2, t("Chạm vùng dưới đồng hồ và chọn AI;DR.", "Tap the area below the clock and pick AI;DR."))
      }
      SettingsGroup(
        header: t("Gửi tin từ ứng dụng khác", "Send a story from another app"),
        footer: t(
          "Làm một lần. Sau đó AI;DR nằm trong bảng chia sẻ của Safari và các ứng dụng khác, để bạn gợi ý một bài cho bản tin.",
          "You do this once. AI;DR then shows in the share menu of Safari and other apps, so you can suggest a story for the edition.")
      ) {
        step(1, t("Mở bảng chia sẻ bằng nút bên dưới.", "Open the share menu with the button below."))
        step(2, t(
          "Trong danh sách, chạm Sửa hành động và bật “Gửi cho AI;DR”.",
          "In the list, tap Edit Actions and turn on “Send to AI;DR”.")
        )
        step(3, t(
          "Ở hàng icon, vuốt đến cuối, chạm nút ba chấm, rồi thêm “Gửi cho AI;DR”.",
          "In the icon row, swipe to the end, tap the three dots, and add “Send to AI;DR”.")
        )
        ShareLink(item: URL(string: "https://aidr.today")!) {
          Label(t("Mở bảng chia sẻ", "Open the share menu"), systemImage: "square.and.arrow.up")
        }
        .foregroundStyle(Palette.accent)
        .accessibilityIdentifier("settings-open-share")
      }
    }
    .modifier(SettingsPage(title: t("Widget và chia sẻ", "Widgets and sharing"), done: t("Xong", "Done")))
  }

  private func step(_ number: Int, _ text: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Spacing.md) {
      Text("\(number)")
        .font(.inter(16, .semibold, relativeTo: .body))
        .monospacedDigit()
        .foregroundStyle(Palette.mutedForeground)
      Text(text)
    }
    .accessibilityElement(children: .combine)
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
