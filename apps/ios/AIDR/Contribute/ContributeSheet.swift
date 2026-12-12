import AIDRKit
import SwiftUI

enum ContributeLink {
  static let submitPage = "https://aidr.today/submit"

  static func parse(_ text: String) -> URL? {
    let tokens = text.split(whereSeparator: \.isWhitespace).map(String.init)
    let token = tokens.first(where: { $0.lowercased().hasPrefix("http") }) ?? (tokens.count == 1 ? tokens[0] : "")
    guard !token.isEmpty else { return nil }
    let candidate = token.contains("://") ? token : "https://" + token
    guard let url = URL(string: candidate), let scheme = url.scheme?.lowercased(),
      scheme == "http" || scheme == "https", let host = url.host(), host.contains(".")
    else { return nil }
    return url
  }

  static func submit(_ link: URL, lang: Lang) -> URL? {
    guard let value = link.absoluteString.addingPercentEncoding(withAllowedCharacters: unreserved) else { return nil }
    return URL(string: "\(submitPage)?lang=\(lang.rawValue)&url=\(value)")
  }

  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
}

@MainActor
@Observable
final class ContributeDraft {
  var text = ""
}

struct ContributeSheet: View {
  let lang: Lang

  @State private var draft = ContributeDraft()
  @State private var web: StoryLink?
  @State private var tried = false
  @FocusState private var fieldFocused: Bool
  @Environment(\.dismiss) private var dismiss

  private var link: URL? { ContributeLink.parse(draft.text) }

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: 0) {
        Text(
          lang == .vi
            ? "Thấy một tin AI đáng đọc? Gửi đường dẫn cho AI;DR. Mỗi tin gửi đến đều được đọc, tin hay sẽ vào bản tin."
            : "Found an AI story worth reading? Send AI;DR the link. Every link gets read, and the good ones make the edition."
        )
        .font(.inter(15, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
        field
          .padding(.top, Spacing.lg)
        if tried && link == nil {
          Label(
            lang == .vi ? "Chưa đúng đường dẫn. Hãy dán một liên kết như example.com/bai-viet." : "That doesn't look like a link. Paste one like example.com/story.",
            systemImage: "exclamationmark.circle"
          )
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .padding(.top, Spacing.sm)
          .accessibilityIdentifier("contribute-invalid")
        }
        Button(action: send) {
          Label(lang == .vi ? "Gửi tin" : "Send link", systemImage: "paperplane")
            .font(.inter(16, .semibold, relativeTo: .body))
            .foregroundStyle(Palette.signalInk)
            .frame(maxWidth: .infinity)
        }
        .aidrGlassButton(prominent: true)
        .tint(Palette.signal)
        .controlSize(.large)
        .disabled(draft.text.isEmpty)
        .padding(.top, Spacing.lg)
        .accessibilityIdentifier("contribute-send")
        Text(lang == .vi ? "Mở aidr.today để đăng nhập và gửi." : "Opens aidr.today, where you sign in to send it.")
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(Palette.mutedForeground)
          .padding(.top, Spacing.sm)
        Spacer(minLength: 0)
      }
      .padding(Spacing.xl)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(Palette.background)
      .navigationTitle(lang == .vi ? "Gợi ý tin" : "Suggest a story")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(lang == .vi ? "Đóng" : "Close") { dismiss() }
            .accessibilityIdentifier("contribute-close")
        }
      }
    }
    .presentationDetents([.medium, .large])
    .fullScreenCover(item: $web) { link in
      StorySafariView(url: link.url).ignoresSafeArea()
    }
  }

  private var field: some View {
    HStack(spacing: Spacing.sm) {
      TextField("https://", text: $draft.text)
        .font(.inter(16, relativeTo: .body))
        .keyboardType(.URL)
        .textContentType(.URL)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(.send)
        .focused($fieldFocused)
        .onSubmit(send)
        .accessibilityLabel(lang == .vi ? "Đường dẫn" : "Link")
        .accessibilityIdentifier("contribute-url")
      if draft.text.isEmpty {
        pasteButton(into: draft)
      } else {
        Button {
          draft.text = ""
          tried = false
        } label: {
          Image(systemName: "xmark.circle.fill")
            .foregroundStyle(Palette.mutedForeground)
            .frame(minWidth: 32, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(lang == .vi ? "Xoá" : "Clear")
        .accessibilityIdentifier("contribute-clear")
      }
    }
    .padding(.leading, Spacing.md)
    .padding(.trailing, Spacing.xs)
    .frame(minHeight: 50)
    .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: Radius.picture, style: .continuous).strokeBorder(Palette.border, lineWidth: 0.5)
    }
  }

  private func pasteButton(into model: ContributeDraft) -> some View {
    PasteButton(payloadType: String.self) { @Sendable strings in
      let pasted = strings.first ?? ""
      Task { @MainActor in
        model.text = ContributeLink.parse(pasted)?.absoluteString ?? pasted
      }
    }
    .labelStyle(.iconOnly)
    .buttonBorderShape(.capsule)
    .accessibilityIdentifier("contribute-paste")
  }

  private func send() {
    tried = true
    guard let link, let page = ContributeLink.submit(link, lang: lang) else { return }
    fieldFocused = false
    web = StoryLink(url: page)
  }
}

struct ContributeButton: View {
  let lang: Lang
  let title: String
  var systemImage = "plus"

  @State private var showing = false

  var body: some View {
    Button { showing = true } label: {
      Label(title, systemImage: systemImage)
        .font(.inter(14, .medium, relativeTo: .subheadline))
    }
    .aidrGlassButton()
    .sheet(isPresented: $showing) { ContributeSheet(lang: lang) }
  }
}
