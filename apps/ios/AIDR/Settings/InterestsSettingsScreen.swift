import AIDRKit
import SwiftUI

/// Settings > Interests: the topics the reader follows (the same ones as
/// Today's topic sheet and the first-launch setup), "Only my topics", and that
/// setup again. The footers say exactly what the interests and the switch change.
struct InterestsSettingsScreen: View {
  @Bindable var store: ReaderPrefsStore
  @State private var cover: Cover?
  @State private var deck = TasteDeckLoader()
  @Environment(AppState.self) private var app

  /// What the page shows full screen: the setup again, or the taste test.
  private enum Cover: String, Identifiable {
    case setup, tasteTest

    var id: String { rawValue }
  }

  private var lang: Lang { store.prefs.language.resolve() }
  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  /// What the interests do, here and in the setup.
  static func explainer(_ lang: Lang) -> String {
    lang.pick(
      "3 tin đầu vẫn giống với mọi người. Tin về các chủ đề này được đưa lên trong Feed, sau 3 tin đầu, và có mục “Dành cho bạn” dưới bản tin ở Hôm nay. Không tin nào bị ẩn, trừ khi bạn bật “Chỉ chủ đề của tôi”. Lựa chọn chỉ nằm trên iPhone này.",
      "The top 3 stories stay the same for everyone. Stories on these topics move up in Feed, after the top 3, and get a “For you” list under the brief on Today. Nothing is hidden unless you turn on “Only my topics”. Your picks stay on this iPhone.")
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
          "Các danh sách tin ở Hôm nay chỉ còn các chủ đề đã chọn. Bản tin vẫn giống với mọi người, và Feed không đổi. Chưa chọn chủ đề nào thì không có gì thay đổi.",
          "Today’s story lists keep only the topics you picked. The brief stays the same for everyone, and Feed does not change. With none picked, nothing changes."))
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
        if !deck.deck.isEmpty {
          Button(t("Làm lại bài thử gu", "Redo the taste test")) { cover = .tasteTest }
            .foregroundStyle(Palette.accent)
            .accessibilityIdentifier("settings-redo-taste")
        }
        if hiddenCount > 0 {
          Button(unhideTitle) { LearnedTaste.shared.unhideAll(known: deck.stories) }
            .foregroundStyle(Palette.accent)
            .accessibilityIdentifier("settings-unhide-stories")
        }
        Button(t("Xóa những gì AI;DR đã học", "Reset what AI;DR learned")) { LearnedTaste.shared.reset() }
          .foregroundStyle(Palette.accent)
          .accessibilityIdentifier("settings-reset-taste")
      } footer: {
        SettingsFootnote(text: t(
          "Những gì bạn thích, ẩn hoặc mở chỉ nằm trên iPhone này.",
          "What you like, hide or open stays on this iPhone."))
      }
      .listRowBackground(Palette.muted)

      Section {
        Button(t("Chạy lại phần thiết lập", "Run setup again")) { cover = .setup }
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
    .task(id: lang) { await deck.load(lang: lang) }
    .fullScreenCover(item: $cover) { which in
      switch which {
      case .setup:
        OnboardingFlow(store: store) { _ in cover = nil }
      case .tasteTest:
        TasteTestView(
          stories: deck.deck, lang: lang,
          onDone: { profile, interests in
            store.prefs.interests = interests
            LearnedTaste.shared.replace(profile)
            cover = nil
          },
          onClose: { cover = nil })
      }
    }
  }

  private var hiddenCount: Int { LearnedTaste.shared.profile.hidden.count }

  private var unhideTitle: String {
    let count = hiddenCount
    return t("Bỏ ẩn \(count) tin", "Unhide \(count) \(count == 1 ? "story" : "stories")")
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
