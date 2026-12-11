import AIDRKit
import SwiftUI

/// Settings > Interests: the topics the reader follows, and the first-launch
/// setup again. The footer says exactly what the interests change.
struct InterestsSettingsScreen: View {
  @Bindable var store: ReaderPrefsStore
  @State private var rerun = false
  @Environment(AppState.self) private var app

  private var lang: Lang { store.prefs.language.resolve() }
  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  /// What the interests do, here and in the setup.
  static func explainer(_ lang: Lang) -> String {
    lang.pick(
      "Tin về các chủ đề này được đưa lên trong Feed, sau 3 tin đầu, và có mục “Dành cho bạn” dưới bản tin ở Hôm nay. Không tin nào bị ẩn, trừ khi bạn bật “Chỉ chủ đề của tôi” trong Cài đặt: khi đó Feed hôm nay và các danh sách tin ở Hôm nay chỉ còn các chủ đề này. Bản tin ở Hôm nay và các ngày cũ trong Feed vẫn đầy đủ. Lựa chọn chỉ nằm trên iPhone này.",
      "Stories on these topics move up in Feed, after the top 3, and get a “For you” list under the brief on Today. Nothing is hidden unless you turn on “Only my topics” in Settings: then today’s Feed and the story lists on Today keep just these topics. The brief on Today and earlier days in Feed stay complete. Your picks stay on this iPhone.")
  }

  /// The Settings row's value: none, the one interest, or how many.
  static func summary(_ interests: Set<ReaderInterest>, lang: Lang) -> String {
    switch interests.count {
    case 0: lang.pick("Chưa chọn", "None")
    case 1: interests.first?.title(lang) ?? ""
    default: lang.pick("\(interests.count) chủ đề", "\(interests.count) topics")
    }
  }

  var body: some View {
    Form {
      Section {
        ForEach(ReaderInterest.allCases) { interest in
          row(interest)
        }
      } footer: {
        SettingsFootnote(text: Self.explainer(lang))
      }
      .listRowBackground(Palette.muted)

      Section {
        Toggle(t("Chỉ chủ đề của tôi", "Only my topics"), isOn: $store.prefs.onlyMyTopics)
          .tint(Palette.signal)
          .accessibilityIdentifier("settings-only-my-topics")
      } footer: {
        SettingsFootnote(text: t(
          "Chỉ hiện tin về các chủ đề đã chọn. Chưa chọn chủ đề nào thì không có gì thay đổi.",
          "Shows only stories on the topics you picked. With none picked, nothing changes."))
      }
      .listRowBackground(Palette.muted)

      Section {
        ForEach(DailyPick.allCases) { pick in
          Button {
            app.showSettings = false
            app.routeRequest = pick.route
          } label: {
            HStack(spacing: Spacing.md) {
              Image(systemName: pick.symbol)
                .font(.system(size: 16, weight: .medium))
                .frame(width: 24)
                .accessibilityHidden(true)
              Text(pick.title(lang))
              Spacer()
              Image(systemName: "chevron.right")
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(Palette.mutedForeground)
                .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
          }
          .foregroundStyle(Palette.foreground)
          .accessibilityIdentifier("settings-daily-pick-\(pick.rawValue)")
        }
      } header: {
        SettingsHeader(text: t("Mục mỗi ngày", "Daily picks"), lang: lang)
      } footer: {
        SettingsFootnote(text: t(
          "Mở trên tab Hôm nay. Đọc được khi ngoại tuyến sau lần tải đầu.",
          "They open on Today, and work offline once loaded."))
      }
      .listRowBackground(Palette.muted)

      Section {
        Button(t("Chạy lại phần thiết lập", "Run setup again")) { rerun = true }
          .foregroundStyle(Palette.accent)
          .accessibilityIdentifier("settings-rerun-setup")
      } footer: {
        SettingsFootnote(text: t(
          "Đi lại các bước ngôn ngữ, chủ đề, giao diện và bản tin hằng ngày. Bỏ qua sẽ giữ nguyên như hiện tại.",
          "Walks through language, interests, look and the daily brief again. Skip keeps what you have now."))
      }
      .listRowBackground(Palette.muted)
    }
    .modifier(SettingsPage(title: t("Chủ đề quan tâm", "Interests"), done: t("Xong", "Done")))
    .fullScreenCover(isPresented: $rerun) {
      OnboardingFlow(store: store) { _ in rerun = false }
    }
  }

  private func row(_ interest: ReaderInterest) -> some View {
    let selected = store.prefs.interests.contains(interest)
    return Button {
      store.prefs.interests.formSymmetricDifference([interest])
    } label: {
      HStack(spacing: Spacing.md) {
        Image(systemName: interest.symbol)
          .font(.system(size: 16, weight: .medium))
          .foregroundStyle(Palette.topic(interest.color))
          .frame(width: 24)
          .accessibilityHidden(true)
        VStack(alignment: .leading, spacing: 2) {
          Text(interest.title(lang))
          Text(interest.blurb(lang))
            .font(.inter(13, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
        }
        Spacer()
        if selected {
          Image(systemName: "checkmark")
            .font(.system(size: 15, weight: .semibold))
            .accessibilityHidden(true)
        }
      }
      .contentShape(Rectangle())
    }
    .foregroundStyle(Palette.foreground)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("settings-interest-\(interest.rawValue)")
  }
}
