import AIDRKit
import ClerkKit
import SwiftUI

/// The row in Settings, Privacy. It stays after the feature is switched off
/// while anything is stored, also from another device, so it can be deleted.
struct StoryAgentDataSection: View {
  let lang: Lang

  var body: some View {
    let user = Clerk.shared.user?.id
    Group {
      if let user,
        StoryAgent.stored.user == user || StoryAgentConsent.given(by: user) || StoryAgent.availability.isOffered(to: user)
      {
        Section {
          NavigationLink {
            StoryAgentDataScreen(lang: lang)
          } label: {
            Text(StoryAgentDataScreen.title(lang))
          }
          .accessibilityIdentifier("settings-story-agent")
        } footer: {
          SettingsFootnote(text: lang.pick(
            "Câu hỏi, câu trả lời, ghi chú và chủ đề lưu cùng tài khoản của bạn.",
            "The questions, answers, notes and topics kept with your account."))
        }
        .listRowBackground(Palette.muted)
      }
    }
  }
}

struct StoryAgentDataScreen: View {
  let lang: Lang

  @State private var data = StoryAgentData(remote: StoryAgent.remote)
  @State private var confirming = false
  @State private var working = false

  static func title(_ lang: Lang) -> String { lang.pick("Hỏi về tin", "Story questions") }

  var body: some View {
    Form {
      if let overview = data.overview {
        if overview.isEmpty {
          Section {
            Text(t("Chưa lưu gì.", "Nothing is stored."))
              .foregroundStyle(Palette.mutedForeground)
              .accessibilityIdentifier("story-agent-data-empty")
          }
          .listRowBackground(Palette.muted)
        }
        stories(overview.stories)
        notes(overview.notes)
        topics(overview.interests)
      } else if !data.failed {
        ProgressView().frame(maxWidth: .infinity).listRowBackground(Palette.muted)
      }
      if data.failed {
        Section {
          Text(t("Không tải hoặc xóa được. Kiểm tra mạng rồi thử lại.", "Couldn't load or delete it. Check your connection and try again."))
          Button(t("Thử lại", "Try again")) { Task { await data.load() } }
        }
        .listRowBackground(Palette.muted)
      }
      deleteSection
    }
    .disabled(working)
    .modifier(SettingsPage(title: Self.title(lang), done: t("Xong", "Done")))
    .task { await data.load() }
  }

  @ViewBuilder private func stories(_ stories: [StoryAgentStory]) -> some View {
    if !stories.isEmpty {
      Section {
        ForEach(stories) { story in
          NavigationLink {
            StoryAgentTranscript(story: story, lang: lang)
          } label: {
            Text(verbatim: story.name(lang)).lineLimit(2)
          }
          .swipeActions { deleteButton(.story(story.id)) }
        }
      } header: {
        SettingsHeader(text: t("Tin bạn đã hỏi", "Stories you asked about"), lang: lang)
      }
      .listRowBackground(Palette.muted)
    }
  }

  @ViewBuilder private func notes(_ notes: [StoryAgentNote]) -> some View {
    if !notes.isEmpty {
      Section {
        ForEach(notes) { note in
          HStack {
            Text(verbatim: note.text)
            Spacer()
            deleteButton(.note(note.id))
              .labelStyle(.iconOnly)
              .buttonStyle(.borderless)
              .accessibilityLabel(t("Xóa ghi chú: ", "Delete note: ") + note.text)
          }
        }
      } header: {
        SettingsHeader(text: t("Ghi chú bạn nhờ nhớ", "Notes you asked it to remember"), lang: lang)
      }
      .listRowBackground(Palette.muted)
    }
  }

  @ViewBuilder private func topics(_ topics: [String]) -> some View {
    if !topics.isEmpty {
      Section {
        Text(verbatim: topics.joined(separator: ", "))
      } header: {
        SettingsHeader(text: t("Chủ đề của các tin đó", "Topics of those stories"), lang: lang)
      }
      .listRowBackground(Palette.muted)
    }
  }

  private var deleteSection: some View {
    Section {
      Button(t("Xóa tất cả", "Delete everything"), role: .destructive) { confirming = true }
        .accessibilityIdentifier("story-agent-data-delete")
        .confirmationDialog(
          t("Xóa mọi câu hỏi, câu trả lời, ghi chú và chủ đề?", "Delete every question, answer, note and topic?"),
          isPresented: $confirming, titleVisibility: .visible
        ) {
          Button(t("Xóa tất cả", "Delete everything"), role: .destructive) { deleteEverything() }
          Button(t("Hủy", "Cancel"), role: .cancel) {}
        }
    } footer: {
      SettingsFootnote(text: t(
        "Xóa tất cả cũng rút lại sự đồng ý của bạn: lần hỏi sau ứng dụng sẽ hỏi lại. Số câu hỏi đã dùng hôm nay không đổi.",
        "Deleting everything also withdraws your consent, so the app asks again before your next question. Today's question count stays."))
    }
    .listRowBackground(Palette.muted)
  }

  private func deleteButton(_ target: StoryAgentDeletion) -> some View {
    Button(role: .destructive) {
      run { await data.delete(target) }
    } label: {
      Label(t("Xóa", "Delete"), systemImage: "trash")
    }
  }

  private func deleteEverything() {
    // First, so a lost reply cannot leave the consent standing.
    StoryAgentConsent.withdraw()
    run { await data.delete(.everything) }
  }

  private func run(_ work: @escaping @MainActor () async -> Void) {
    working = true
    Task {
      await work()
      working = false
    }
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}

private struct StoryAgentTranscript: View {
  let story: StoryAgentStory
  let lang: Lang

  @State private var messages: [StoryAgentMessage]?
  @State private var failed = false
  @State private var web: StoryLink?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.lg) {
        if let messages {
          ForEach(messages) { message in
            StoryAgentBubble(message: message, lang: lang) { web = StoryLink(url: $0) }
          }
        } else if failed {
          LoadFailedView(lang: lang, isRetrying: false) { await load() }
        } else {
          ProgressView().frame(maxWidth: .infinity)
        }
      }
      .padding(Spacing.xl - 4)
    }
    .modifier(SettingsPage(title: story.name(lang), done: lang.pick("Xong", "Done")))
    .task { await load() }
    .fullScreenCover(item: $web) { StorySafariView(url: $0.url) }
  }

  private func load() async {
    do {
      messages = try await StoryAgent.remote.messages(story: story.id)
      failed = false
    } catch is CancellationError {
    } catch {
      failed = true
    }
  }
}
