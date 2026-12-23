import AIDRKit
import ClerkKit
import SwiftUI

@MainActor
@Observable
final class ContributeDraft {
  var text = ""
}

struct ContributeSheet: View {
  let lang: Lang

  @State private var draft = ContributeDraft()
  @State private var tried = false
  @State private var phase: Phase = .idle
  @FocusState private var fieldFocused: Bool
  @Environment(\.dismiss) private var dismiss

  private enum Phase: Equatable {
    case idle, sending, sent, failed(String)
  }

  private var link: URL? { ContributeLink.parse(draft.text) }

  /// A link that needs no second try: this reader just sent it, or AI;DR had it before.
  private var outcome: ContributeResult.Outcome? {
    switch phase {
    case .sent: .sent
    case .failed("already_submitted"): .known
    default: nil
    }
  }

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
        } else if let outcome {
          ContributeResult(outcome: outcome, lang: lang)
            .padding(.top, Spacing.md)
            .accessibilityIdentifier("contribute-status")
        } else {
          Text(statusText)
            .font(.inter(13, relativeTo: .footnote))
            .foregroundStyle(Palette.mutedForeground)
            .padding(.top, Spacing.sm)
            .accessibilityIdentifier("contribute-status")
        }
        if outcome != nil {
          Button(action: startOver) {
            Label(lang == .vi ? "Gửi tin khác" : "Send another link", systemImage: "plus")
              .font(.inter(16, .semibold, relativeTo: .body))
              .foregroundStyle(Palette.foreground)
              .frame(maxWidth: .infinity)
          }
          .aidrGlassButton()
          .controlSize(.large)
          .padding(.top, Spacing.lg)
          .accessibilityIdentifier("contribute-another")
        } else {
          Button(action: send) {
            Group {
              if phase == .sending {
                ProgressView()
              } else {
                Label(lang == .vi ? "Gửi tin" : "Send link", systemImage: "paperplane")
              }
            }
            .font(.inter(16, .semibold, relativeTo: .body))
            .foregroundStyle(Palette.signalInk)
            .frame(maxWidth: .infinity)
          }
          .aidrGlassButton(prominent: true)
          .tint(Palette.signal)
          .controlSize(.large)
          .disabled(draft.text.isEmpty || phase == .sending)
          .padding(.top, Spacing.lg)
          .accessibilityIdentifier("contribute-send")
        }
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
  }

  private var statusText: String {
    switch phase {
    case .idle:
      lang == .vi ? "Gửi ngay trong app. Không cần đăng nhập." : "Sends from the app. No sign-in."
    case .sending:
      lang == .vi ? "Đang gửi." : "Sending."
    case .sent:
      ""
    case .failed(let code):
      message(code)
    }
  }

  private func message(_ code: String) -> String {
    switch code {
    case "rate_limited":
      lang == .vi ? "Bạn gửi hơi nhiều. Thử lại sau." : "That's a lot of links. Try again later."
    case "invalid_url":
      lang == .vi
        ? "Chưa đúng đường dẫn. Hãy dán một liên kết như example.com/bai-viet."
        : "That doesn't look like a link. Paste one like example.com/story."
    default:
      lang == .vi
        ? "Chưa gửi được. Kiểm tra mạng rồi thử lại."
        : "Couldn't send it. Check your connection and try again."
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
        .disabled(phase == .sending)
        .onSubmit(send)
        .onChange(of: draft.text) { _, _ in
          if phase != .sending { phase = .idle }
        }
        .accessibilityLabel(lang == .vi ? "Đường dẫn" : "Link")
        .accessibilityIdentifier("contribute-url")
      if draft.text.isEmpty {
        pasteButton(into: draft)
      } else {
        Button {
          draft.text = ""
          tried = false
          phase = .idle
        } label: {
          Image(systemName: "xmark.circle.fill")
            .foregroundStyle(Palette.mutedForeground)
            .frame(minWidth: 32, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(phase == .sending)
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

  private func startOver() {
    draft.text = ""
    tried = false
    phase = .idle
    fieldFocused = true
  }

  private func send() {
    tried = true
    guard let link, phase != .sending else { return }
    fieldFocused = false
    phase = .sending
    let url = link
    Task { await deliver(url) }
  }

  private func deliver(_ url: URL) async {
    let result = await ContributeClient.live.send(
      url: url, anonymousID: AnonymousInstallID.current(), token: await sessionToken())
    guard phase == .sending else { return }
    switch result {
    case .sent:
      phase = .sent
    case .rejected(let code):
      phase = .failed(code)
    case .failed:
      phase = .failed("failed")
    }
  }

  private func sessionToken() async -> String? {
    guard Clerk.shared.user != nil else { return nil }
    return try? await Clerk.shared.auth.getToken()
  }
}

/// What happened to a link, drawn so "sent" and "already here" do not look alike.
private struct ContributeResult: View {
  enum Outcome { case sent, known }

  let outcome: Outcome
  let lang: Lang

  var body: some View {
    HStack(alignment: .top, spacing: Spacing.md) {
      Image(systemName: outcome == .sent ? "checkmark" : "tray.full")
        .font(.system(size: 15, weight: .bold))
        .foregroundStyle(outcome == .sent ? Palette.signalInk : Palette.foreground)
        .frame(width: 34, height: 34)
        .background(outcome == .sent ? Palette.signal : Palette.muted, in: Circle())
      VStack(alignment: .leading, spacing: 2) {
        Text(title)
          .font(.inter(16, .semibold, relativeTo: .body))
          .foregroundStyle(Palette.foreground)
        Text(detail)
          .font(.inter(14, relativeTo: .subheadline))
          .foregroundStyle(Palette.mutedForeground)
      }
      .fixedSize(horizontal: false, vertical: true)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }

  private var title: String {
    switch outcome {
    case .sent: lang == .vi ? "Đã gửi" : "Sent"
    case .known: lang == .vi ? "AI;DR đã có tin này" : "AI;DR already has this story"
    }
  }

  private var detail: String {
    switch outcome {
    case .sent: lang == .vi ? "AI;DR sẽ đọc tin này." : "AI;DR will read it."
    case .known: lang == .vi ? "Bạn không cần gửi lại." : "You don't need to send it again."
    }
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
