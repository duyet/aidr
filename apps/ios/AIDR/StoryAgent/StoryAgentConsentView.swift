import AIDRKit
import SwiftUI

/// Shown before the first question. It names what is sent and each company
/// that receives it (guideline 5.1.2(i)). Nothing is sent before Agree. When
/// this text changes, raise `StoryAgentConsent.version` with the server's.
struct StoryAgentConsentView: View {
  let lang: Lang
  let agree: () -> Void
  let decline: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: Spacing.lg) {
        Text(t("Trước khi bạn hỏi", "Before you ask"))
          .font(.inter(22, .bold, relativeTo: .title2))
          .foregroundStyle(Palette.foreground)
          .accessibilityAddTraits(.isHeader)
        Text(t(
          "Câu trả lời do mô hình AI viết, không phải người, và có thể sai. Hãy xem các nguồn đi kèm.",
          "Answers are written by an AI model, not a person, and can be wrong. Check the sources under them."))
        part(
          t("Những gì được gửi", "What is sent"),
          t(
            "Câu hỏi của bạn, tin này, ngôn ngữ của bạn, vài tin nhắn gần nhất về tin này, các ghi chú bạn nhờ nhớ và các chủ đề bạn hay hỏi. Tên, email và mã tài khoản của bạn không được gửi cho các dịch vụ AI và tìm kiếm.",
            "Your question, this story, your language, the last few messages about it, the notes you asked it to remember and the topics you ask about. Your name, email and account id are not sent to the AI and search services."))
        part(
          t("Ai nhận", "Who receives it"),
          t(
            "aidr.today, máy chủ của chúng tôi, chạy trên Cloudflare.\nAnyRouter, dịch vụ chuyển nội dung tới nhà cung cấp chạy mô hình AI. Hiện là mô hình của DeepSeek và Google.\nFirecrawl, dịch vụ tìm kiếm web, nhận một truy vấn ngắn khi câu trả lời cần tra cứu trên web. Cloudflare Workers AI có thể nhận từ khóa khi tìm trong các tin cũ.",
            "aidr.today, our server, which runs on Cloudflare.\nAnyRouter, which passes it to a provider that runs the AI model. Today those are models from DeepSeek and Google.\nFirecrawl, a web search service, which gets a short search query when the answer needs the web. Cloudflare Workers AI may get the search words for older stories."))
        part(
          t("Những gì được lưu", "What is kept"),
          t(
            "aidr.today lưu câu hỏi, câu trả lời và chủ đề cùng tài khoản của bạn trong 90 ngày, và ghi chú trong một năm. Bạn xem và xóa trong Cài đặt, Quyền riêng tư, Hỏi về tin.",
            "aidr.today keeps your questions, answers and topics with your account for 90 days, and your notes for a year. See and delete them in Settings, Privacy, Story questions."))
        Text(t("Đừng ghi thông tin cá nhân trong câu hỏi.", "Keep personal details out of your questions."))
          .fontWeight(.semibold)
        Link(
          t("Chính sách quyền riêng tư", "Privacy policy"),
          destination: URL(string: "https://aidr.today/privacy?lang=\(lang.rawValue)#iphone-app")!
        )
        .underline()
        .foregroundStyle(Palette.foreground)
        .frame(minHeight: 44)
        .accessibilityIdentifier("story-agent-consent-policy")
      }
      .font(.inter(15, relativeTo: .subheadline))
      .foregroundStyle(Palette.body)
      .padding(Spacing.xl)
      .frame(maxWidth: ReadingMeasure.column, alignment: .leading)
      .frame(maxWidth: .infinity)
    }
    .safeAreaInset(edge: .bottom) {
      VStack(spacing: Spacing.xs) {
        Button(action: agree) {
          Text(t("Đồng ý và tiếp tục", "Agree and continue"))
            .font(.inter(16, .semibold, relativeTo: .body))
            .foregroundStyle(Palette.signalInk)
            .frame(maxWidth: .infinity)
        }
        .aidrGlassButton(prominent: true)
        .tint(Palette.signal)
        .controlSize(.large)
        .accessibilityIdentifier("story-agent-consent-agree")
        Button(action: decline) {
          Text(t("Để sau", "Not now"))
            .font(.inter(15, .medium, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("story-agent-consent-decline")
      }
      .padding(.horizontal, Spacing.xl)
      .padding(.vertical, Spacing.sm)
      .background(Palette.background)
    }
    .accessibilityIdentifier("story-agent-consent")
  }

  private func part(_ title: String, _ text: String) -> some View {
    VStack(alignment: .leading, spacing: Spacing.xs) {
      Text(title)
        .font(.inter(15, .semibold, relativeTo: .subheadline))
        .foregroundStyle(Palette.foreground)
        .accessibilityAddTraits(.isHeader)
      ForEach(text.components(separatedBy: "\n"), id: \.self) { line in
        Text(line).fixedSize(horizontal: false, vertical: true)
      }
    }
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }
}
