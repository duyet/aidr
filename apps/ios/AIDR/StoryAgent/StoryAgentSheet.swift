import AIDRKit
import ClerkKit
import SwiftUI

/// The entry on a story. Empty unless the reader is signed in and aidr.today
/// says questions are on.
struct StoryAgentEntry: View {
  let storyID: String
  let lang: Lang
  let isCurrent: Bool

  @State private var showing = false
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    let user = Clerk.shared.user?.id
    VStack(spacing: 0) {
      if let user, StoryAgent.availability.isOffered(to: user) {
        Button { showing = true } label: {
          HStack(spacing: 6) {
            Image(systemName: "bubble.left.and.text.bubble.right").accessibilityHidden(true)
            Text(StoryAgentCopy.title(lang))
          }
          .font(.inter(15, .semibold, relativeTo: .subheadline))
          .foregroundStyle(Palette.foreground)
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("story-agent-open")
        .sheet(isPresented: $showing) {
          StoryAgentSheet(storyID: storyID, user: user, lang: lang)
        }
      }
    }
    // Also when the app comes forward, so a check that failed on this story is
    // made again without leaving it.
    .task(id: isCurrent && scenePhase == .active ? user ?? "" : "") {
      if isCurrent, scenePhase == .active { await StoryAgent.availability.check(user) }
    }
  }
}

struct StoryAgentSheet: View {
  let user: String
  let lang: Lang

  @State private var chat: StoryAgentChat
  @State private var agreed: Bool
  @State private var confirmingDelete = false
  @Environment(\.dismiss) private var dismiss

  init(storyID: String, user: String, lang: Lang) {
    self.user = user
    self.lang = lang
    _chat = State(initialValue: StoryAgentChat(storyID: storyID, remote: StoryAgent.remote))
    _agreed = State(initialValue: StoryAgentConsent.given(by: user))
  }

  var body: some View {
    NavigationStack {
      Group {
        if agreed {
          StoryAgentChatView(chat: chat, lang: lang)
        } else {
          StoryAgentConsentView(
            lang: lang,
            agree: {
              StoryAgentConsent.give(by: user)
              agreed = true
            },
            decline: { dismiss() })
        }
      }
      .background(Palette.background)
      .navigationTitle(StoryAgentCopy.title(lang))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(lang.pick("Đóng", "Close")) { dismiss() }
            .accessibilityIdentifier("story-agent-close")
        }
        if !chat.messages.isEmpty {
          ToolbarItem(placement: .primaryAction) {
            Button(role: .destructive) { confirmingDelete = true } label: {
              Label(lang.pick("Xóa cuộc trò chuyện", "Delete chat"), systemImage: "trash")
            }
            .disabled(chat.phase != .ready)
            .accessibilityIdentifier("story-agent-delete")
          }
        }
      }
      .confirmationDialog(
        lang.pick("Xóa các câu hỏi và câu trả lời về tin này?", "Delete the questions and answers about this story?"),
        isPresented: $confirmingDelete, titleVisibility: .visible
      ) {
        Button(lang.pick("Xóa cuộc trò chuyện", "Delete chat"), role: .destructive) {
          Task { await chat.deleteChat() }
        }
        Button(lang.pick("Hủy", "Cancel"), role: .cancel) {}
      }
    }
    .tint(Palette.foreground)
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }
}

struct StoryAgentChatView: View {
  @Bindable var chat: StoryAgentChat
  let lang: Lang

  @State private var web: StoryLink?
  @FocusState private var typing: Bool
  @Environment(\.scenePhase) private var scenePhase

  private static let bottom = "story-agent-bottom"

  private var reset: String {
    StoryAgentChat.nextReset(after: Date())
      .formatted(Date.FormatStyle(date: .omitted, time: .shortened, locale: lang.locale))
  }

  var body: some View {
    ScrollViewReader { proxy in
      ScrollView {
        VStack(alignment: .leading, spacing: Spacing.lg) {
          if chat.phase == .loading {
            ProgressView().frame(maxWidth: .infinity).padding(.top, Spacing.xxl)
          } else if chat.messages.isEmpty, chat.pending == nil {
            empty
          }
          ForEach(chat.messages) { message in
            StoryAgentBubble(message: message, lang: lang) { web = StoryLink(url: $0) }
          }
          if let pending = chat.pending {
            StoryAgentBubble(message: StoryAgentMessage(id: -1, role: "reader", text: pending), lang: lang) { _ in }
            HStack(spacing: Spacing.sm) {
              ProgressView()
              Text(lang.pick("Đang đọc và tìm. Có thể mất tới một phút.", "Reading and searching. This can take up to a minute."))
                .font(.inter(13, relativeTo: .footnote))
                .foregroundStyle(Palette.mutedForeground)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("story-agent-waiting")
          }
          Color.clear.frame(height: 1).id(Self.bottom).accessibilityHidden(true)
        }
        .padding(.horizontal, Spacing.xl - 4)
        .padding(.top, Spacing.lg)
        .frame(maxWidth: ReadingMeasure.column, alignment: .leading)
        .frame(maxWidth: .infinity)
      }
      .scrollDismissesKeyboard(.interactively)
      .onChange(of: [chat.messages.count, chat.pending == nil ? 0 : 1]) { _, _ in
        withAnimation(Motion.quick) { proxy.scrollTo(Self.bottom, anchor: .bottom) }
      }
    }
    .safeAreaInset(edge: .bottom) { composer }
    .task { await chat.load() }
    .task { await chat.followResets() }
    .onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await chat.refreshLimit() } }
    }
    .fullScreenCover(item: $web) { StorySafariView(url: $0.url) }
    .accessibilityIdentifier("story-agent-chat")
  }

  private var empty: some View {
    VStack(alignment: .leading, spacing: Spacing.md) {
      Text(lang.pick(
        "Hỏi thêm về tin này. Câu trả lời dựa trên tin, các tin cũ của AI;DR và web, kèm nguồn.",
        "Ask more about this story. Answers use the story, older AI;DR stories and the web, with sources."))
        .font(.inter(15, relativeTo: .subheadline))
        .foregroundStyle(Palette.mutedForeground)
        .fixedSize(horizontal: false, vertical: true)
      ForEach(StoryAgentCopy.starters(lang), id: \.self) { starter in
        Button {
          chat.draft = starter
          send()
        } label: {
          Text(starter)
            .font(.inter(15, .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.foreground)
            .padding(.horizontal, Spacing.md)
            .padding(.vertical, Spacing.sm)
            .frame(minHeight: 44)
            .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!chat.isOpen)
      }
      Text(lang.pick(
        "Bắt đầu bằng “Nhớ rằng…” để lưu một ghi chú cho các câu trả lời sau.",
        "Start with “Remember that…” to save a note for later answers."))
        .font(.inter(13, relativeTo: .footnote))
        .foregroundStyle(Palette.mutedForeground)
    }
  }

  private var footnote: String? {
    if chat.remaining == 0 { return StoryAgentCopy.limitReached(chat.limit, reset: reset, lang: lang) }
    if chat.overBy > 0 {
      return lang.pick("Dài hơn giới hạn \(chat.overBy) ký tự", "\(chat.overBy) characters over the limit")
    }
    if let error = chat.error { return StoryAgentCopy.error(error, limit: chat.limit, reset: reset, lang: lang) }
    return chat.remaining.map { StoryAgentCopy.remaining($0, lang: lang) }
  }

  private var composer: some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      if let footnote {
        Text(footnote)
          .font(.inter(13, relativeTo: .footnote))
          .foregroundStyle(chat.error == nil && chat.overBy == 0 ? Palette.mutedForeground : Palette.foreground)
          .fixedSize(horizontal: false, vertical: true)
          .accessibilityIdentifier("story-agent-status")
      }
      HStack(alignment: .bottom, spacing: Spacing.sm) {
        TextField(lang.pick("Câu hỏi của bạn", "Your question"), text: $chat.draft, axis: .vertical)
          .font(.inter(16, relativeTo: .body))
          .lineLimit(1...5)
          .focused($typing)
          .padding(.vertical, Spacing.md)
          .accessibilityIdentifier("story-agent-question")
        Button(action: send) {
          Image(systemName: "arrow.up.circle.fill")
            .font(.system(size: 28))
            .foregroundStyle(chat.canSend ? Palette.signal : Palette.mutedForeground)
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!chat.canSend)
        .accessibilityLabel(lang.pick("Gửi câu hỏi", "Send question"))
        .accessibilityIdentifier("story-agent-send")
      }
      .padding(.leading, Spacing.md)
      .background(Palette.card, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
      .overlay {
        RoundedRectangle(cornerRadius: Radius.picture, style: .continuous).strokeBorder(Palette.border, lineWidth: 0.5)
      }
    }
    .padding(.horizontal, Spacing.xl - 4)
    .padding(.vertical, Spacing.sm)
    .background(Palette.background)
  }

  private func send() {
    typing = false
    Task {
      if let answer = await chat.send(lang: lang) {
        AccessibilityNotification.Announcement(answer.text).post()
      } else if let error = chat.error {
        AccessibilityNotification.Announcement(
          StoryAgentCopy.error(error, limit: chat.limit, reset: reset, lang: lang)
        ).post()
      }
    }
  }
}

/// One message. The text is shown as it is, never as Markdown: a link opens
/// only from the source list, which the server builds.
struct StoryAgentBubble: View {
  let message: StoryAgentMessage
  let lang: Lang
  let open: (URL) -> Void

  var body: some View {
    if message.isReader {
      Text(verbatim: message.text)
        .font(.inter(16, relativeTo: .body))
        .foregroundStyle(Palette.foreground)
        .textSelection(.enabled)
        .padding(.horizontal, Spacing.md)
        .padding(.vertical, Spacing.sm)
        .background(Palette.muted, in: RoundedRectangle(cornerRadius: Radius.picture, style: .continuous))
        .padding(.leading, Spacing.xxl)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .accessibilityLabel(lang.pick("Bạn hỏi: ", "You asked: ") + message.text)
    } else {
      VStack(alignment: .leading, spacing: Spacing.sm) {
        Text(verbatim: message.text)
          .font(.inter(16, relativeTo: .body))
          .foregroundStyle(Palette.body)
          .textSelection(.enabled)
          .accessibilityLabel(lang.pick("AI trả lời: ", "AI answered: ") + message.text)
        ForEach(message.sources) { source in sourceRow(source) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  @ViewBuilder private func sourceRow(_ source: StoryAgentSource) -> some View {
    let label = HStack(alignment: .firstTextBaseline, spacing: 6) {
      Text(verbatim: "[\(source.n)]").foregroundStyle(Palette.mutedForeground)
      Text(verbatim: source.title).multilineTextAlignment(.leading)
      if let host = source.link?.host() {
        Text(verbatim: host).foregroundStyle(Palette.mutedForeground).lineLimit(1)
      }
    }
    .font(.inter(13, relativeTo: .footnote))
    .foregroundStyle(Palette.foreground)
    .frame(minHeight: 44, alignment: .leading)
    .contentShape(Rectangle())
    if let url = source.link {
      Button { open(url) } label: { label }
        .buttonStyle(.plain)
        .accessibilityLabel(lang.pick("Nguồn \(source.n): ", "Source \(source.n): ") + source.title)
        .accessibilityAddTraits(.isLink)
    } else {
      label
    }
  }
}
