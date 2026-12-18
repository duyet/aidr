import AIDRKit
import Foundation
import Testing

struct ModelFeedbackTests {
  @Test func aModelNoteIsFeedbackWithNoStoryId() throws {
    let feedback = ModelFeedback(api: APIClient(seen: nil))
    let request = try #require(feedback.request(note: "Model Fern-3 (fernlab): Missing logo"))
    #expect(request.httpMethod == "POST")
    #expect(request.url?.path() == "/api/report")
    let body = try #require(request.httpBody)
    let json = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
    #expect(json["v"] as? Int == 2)
    #expect(json["target"] as? String == "feedback")
    #expect(json["reason"] as? String == "other")
    #expect(json["note"] as? String == "Model Fern-3 (fernlab): Missing logo")
    #expect(json["item_id"] == nil)
  }

  @Test func anEmptyOrOverlongNoteIsNotSent() {
    let feedback = ModelFeedback(api: APIClient(seen: nil))
    #expect(feedback.request(note: "  ") == nil)
    #expect(feedback.request(note: String(repeating: "a", count: 501)) == nil)
  }

  @Test func theNoteNamesTheModelAndStaysWithinTheLimit() {
    let note = ModelFeedback.note(family: "Fern-3", org: "fernlab", reason: "Missing logo")
    #expect(note == "Model Fern-3 (fernlab): Missing logo")
    let long = ModelFeedback.note(family: String(repeating: "N", count: 600), org: "lab", reason: "Other")
    #expect(long.count == 500)
  }
}

struct LabBannerKindTests {
  @Test func eachLabGetsItsOwnBannerAndAnUnknownLabStaysNeutral() {
    #expect(LabBannerKind.resolve(org: "OpenAI") == .openai)
    #expect(LabBannerKind.resolve(org: "anthropic") == .anthropic)
    #expect(LabBannerKind.resolve(org: "google") == .google)
    #expect(LabBannerKind.resolve(org: "meta-llama") == .meta)
    #expect(LabBannerKind.resolve(org: "xAI") == .xai)
    #expect(LabBannerKind.resolve(org: "deepseek-ai") == .deepseek)
    #expect(LabBannerKind.resolve(org: "Qwen") == .qwen)
    #expect(LabBannerKind.resolve(org: "mistralai") == .mistral)
    #expect(LabBannerKind.resolve(org: "moonshotai") == .moonshot)
    #expect(LabBannerKind.resolve(org: "zai-org") == .zai)
    #expect(LabBannerKind.resolve(org: "MiniMax") == .minimax)
    #expect(LabBannerKind.resolve(org: "ByteDance-Seed") == .bytedance)
    #expect(LabBannerKind.resolve(org: "Cohere") == .cohere)
    #expect(LabBannerKind.resolve(org: "stabilityai") == .stability)
    #expect(LabBannerKind.resolve(org: "fernlab") == .neutral)
  }

  @Test func deepseekDoesNotBorrowTheSeedBanner() {
    #expect(LabBannerKind.resolve(org: "deepseek-ai") == .deepseek)
  }
}
