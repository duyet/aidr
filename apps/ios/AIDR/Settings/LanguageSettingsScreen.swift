import AIDRKit
import SwiftUI

struct LanguageSettingsScreen: View {
  @Bindable var store: ReaderPrefsStore

  private var lang: Lang { store.prefs.language.resolve() }

  var body: some View {
    Form {
      Section {
        ForEach(ReaderLanguage.allCases, id: \.self) { option in
          row(option)
        }
      } footer: {
        SettingsFootnote(text: t(
          "“Theo máy” dùng ngôn ngữ của \(DeviceName.en). Ứng dụng, tin và thông báo cùng đổi theo.",
          "System uses your \(DeviceName.en)'s language. The app, the stories and the notifications all switch together."))
      }
      .listRowBackground(Palette.muted)
    }
    .modifier(SettingsPage(title: t("Ngôn ngữ", "Language"), done: t("Xong", "Done")))
  }

  static func name(_ option: ReaderLanguage, in lang: Lang) -> String {
    switch option {
    case .system: lang.pick("Theo máy", "System")
    case .vi: "Tiếng Việt"
    case .en: "English"
    }
  }

  private func row(_ option: ReaderLanguage) -> some View {
    let selected = store.prefs.language == option
    return Button {
      store.prefs.language = option
    } label: {
      HStack {
        VStack(alignment: .leading, spacing: 2) {
          Text(Self.name(option, in: lang))
          if option == .system {
            Text("\(DeviceName.en): " + (ReaderLanguage.system.resolve() == .vi ? "Tiếng Việt" : "English"))
              .font(.inter(14, relativeTo: .callout))
              .foregroundStyle(Palette.mutedForeground)
          }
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
    .accessibilityIdentifier("settings-language-\(option.rawValue)")
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
