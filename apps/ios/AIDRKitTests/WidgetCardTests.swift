import SwiftUI
import XCTest

@testable import AIDRKit

/// Draws every widget to a picture in the test results. XCTest, not Swift Testing: only its attachments
/// can be kept when a test passes. No UI test can place a widget, so these pictures are the review copy.
@MainActor
final class WidgetCardTests: XCTestCase {
  private static let now = Date(timeIntervalSince1970: 1_798_042_260)

  // MARK: Rules

  /// Reading more stories matters more than larger type; a cut headline is never a normal choice.
  func testMoreWholeStoriesComeBeforeLargerType() {
    let tries = WidgetCard.tries(3, sizes: [16, 14])
    XCTAssertEqual(tries.map(\.count), [3, 3, 2, 2, 1, 1])
    XCTAssertEqual(tries.map(\.size), [16, 14, 16, 14, 16, 14])
    XCTAssertTrue(WidgetCard.tries(0, sizes: [16]).isEmpty)
  }

  func testAPictureKeepsItsShape() {
    let box = CGSize(width: 118, height: 90)
    let wide = WidgetCard.fit(CGSize(width: 1200, height: 600), in: box)
    XCTAssertEqual(wide, CGSize(width: 118, height: 59))
    let tall = WidgetCard.fit(CGSize(width: 600, height: 900), in: box)
    XCTAssertEqual(tall, CGSize(width: 60, height: 90))
    XCTAssertEqual(WidgetCard.fit(.zero, in: box), .zero)
  }

  // MARK: Pictures

  func testBrief() throws {
    for lang in [Lang.vi, .en] {
      try attach("widget-brief-\(lang.rawValue)", sheet(Self.news(lang), [.small, .medium, .large]))
    }
    try attach("widget-brief-dark", sheet(Self.news(.vi), [.small, .medium, .large]), dark: true)
    try attach("widget-brief-yellow", sheet(Self.news(.vi), [.small, .medium, .large], color: .yellow))
    try attach("widget-extra-large", sheet(Self.news(.vi), [.extraLarge]))
  }

  func testLead() throws {
    try attach("widget-lead", sheet(Self.news(.vi), [.small, .medium, .large], layout: .lead))
    try attach(
      "widget-lead-no-pictures", sheet(Self.news(.vi), [.small, .medium, .large], layout: .lead, pictures: false))
  }

  /// A long headline with a summary.
  func testLeadLong() throws {
    try attach("widget-lead-long", sheet(Self.news(.en, from: 1), [.small, .medium, .large], layout: .lead))
  }

  func testGridAndStack() throws {
    try attach("widget-grid", sheet(Self.news(.vi), [.small, .medium, .large], layout: .grid))
    try attach("widget-stack", sheet(Self.news(.vi), [.small, .medium, .large], layout: .stack))
  }

  func testClearAndTintedIcons() throws {
    for layout in [WidgetCardLayout.brief, .lead, .stack] {
      try attach(
        "widget-clear-\(layout.rawValue)",
        sheet(Self.news(.vi), [.small, .medium, .large], layout: layout, accented: true)
          .background(LinearGradient(colors: [.orange, .purple, .blue], startPoint: .top, endPoint: .bottom)),
        dark: true)
    }
  }

  func testPapers() throws {
    try attach("widget-papers", sheet(Self.papers, [.small, .medium, .large]))
  }

  func testModels() throws {
    try attach("widget-models", sheet(Self.models, [.small, .medium, .large]))
  }

  func testStates() throws {
    var old = Self.news(.vi)
    old.now = Self.now.addingTimeInterval(12 * 3600)
    try attach("widget-state-old", sheet(old, [.small, .medium]))
    let empty = WidgetCardContent(timeline: .news, headlines: [], edition: WidgetEdition(lang: .vi), now: Self.now)
    try attach("widget-state-empty", sheet(empty, [.small, .medium]))
    try attach(
      "widget-state-standby",
      WidgetCard(Self.news(.vi), size: .small, color: .yellow, hasBackground: false)
        .frame(width: 158, height: 158).background(.black),
      dark: true)
  }

  func testLockScreenInline() throws {
    try attach("widget-lock-inline", lock(.inline, CGSize(width: 234, height: 26)), dark: true)
  }

  func testLockScreenCircular() throws {
    try attach("widget-lock-circular", lock(.circular, CGSize(width: 72, height: 72)), dark: true)
  }

  func testLockScreenRectangular() throws {
    try attach("widget-lock-rectangular", lock(.rectangular, CGSize(width: 160, height: 72)), dark: true)
  }

  // MARK: Helpers

  /// Apple's sizes for an iPhone 393 points wide, and an iPad for the largest.
  private static func points(_ size: WidgetCardSize) -> CGSize {
    switch size {
    case .small: CGSize(width: 158, height: 158)
    case .medium: CGSize(width: 338, height: 158)
    case .extraLarge: CGSize(width: 795, height: 378)
    default: CGSize(width: 338, height: 354)
    }
  }

  private func sheet(
    _ content: WidgetCardContent, _ sizes: [WidgetCardSize], layout: WidgetCardLayout = .brief,
    color: WidgetCardColor = .paper, pictures: Bool = true, accented: Bool = false
  ) -> some View {
    VStack(alignment: .leading, spacing: 20) {
      ForEach(sizes, id: \.self) { size in
        let points = Self.points(size)
        WidgetCard(
          content, size: size, layout: layout, color: color, images: Self.images, pictures: pictures,
          accented: accented
        )
        .frame(width: points.width, height: points.height)
        .background(accented ? Color.white.opacity(0.15) : WidgetCard.background(color))
        .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
      }
    }
    .padding(20)
    .background(accented ? .clear : Color.gray.opacity(0.35))
  }

  /// News, then papers.
  private func lock(_ size: WidgetCardSize, _ points: CGSize) -> some View {
    VStack(spacing: 16) {
      WidgetCard(Self.news(.vi), size: size).frame(width: points.width, height: points.height)
      WidgetCard(Self.papers, size: size).frame(width: points.width, height: points.height)
    }
    .foregroundStyle(.white)
    .padding(24)
    .background(Color.indigo)
  }

  private func attach(_ name: String, _ view: some View, dark: Bool = false) throws {
    let renderer = ImageRenderer(content: view.environment(\.colorScheme, dark ? .dark : .light))
    renderer.scale = 2
    let image = try XCTUnwrap(renderer.uiImage, name)
    XCTAssertGreaterThan(image.size.width, 100, name)
    let shot = XCTAttachment(image: image)
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  private static let images: [String: UIImage] = [
    "00000001": picture(1200, 630, .systemTeal), "00000002": picture(1200, 675, .systemIndigo),
    "00000003": picture(800, 800, .systemOrange), "00000004": picture(600, 900, .systemPink),
    "logo-m1": picture(120, 120, .systemBrown), "logo-m2": picture(120, 120, .systemBrown),
  ]

  /// Marked at its edges, so a crop would show.
  private static func picture(_ width: CGFloat, _ height: CGFloat, _ color: UIColor) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let size = CGSize(width: width, height: height)
    return UIGraphicsImageRenderer(size: size, format: format).image { context in
      color.setFill()
      context.fill(CGRect(origin: .zero, size: size))
      UIColor.white.setStroke()
      let edge = UIBezierPath(rect: CGRect(origin: .zero, size: size).insetBy(dx: width * 0.04, dy: width * 0.04))
      edge.lineWidth = width * 0.02
      edge.stroke()
    }
  }

  private static func news(_ lang: Lang, from position: Int = 0) -> WidgetCardContent {
    let vi: [(String, String, String?)] = [
      ("Phát hành Weights cho GLM-5.4", "huggingface.co", nil),
      ("Đánh giá độc lập về hệ thống kiểm soát và giám sát agent của Anthropic", "metr.org",
        "Các nhà nghiên cứu METR đánh giá hệ thống kiểm soát agent của Anthropic."),
      ("Anthropic thông báo Claude 5.6 không còn đảm bảo đầu ra JSON", "notebookcheck.net", nil),
      ("\"Tôi biết rõ hơn bạn\": Đánh giá việc tự ý ghi đè chỉ dẫn trong 15 LLMs", "arxiv.org", nil),
      ("Dory2.0 4B: mô hình ngôn ngữ vận hành theo vòng lặp, tự dạy chính mình", "research.nvidia.com", nil),
      ("Giải mã đợt công bố tài liệu mật mã của Anthropic", "symbolic.software", nil),
    ]
    let en: [(String, String, String?)] = [
      ("GLM-5.4 Weights Released", "huggingface.co", nil),
      ("METR spent more than 10 weeks reviewing Anthropic's internal agents and over 100 million work logs", "metr.org",
        "Auditors found no serious safety risk, but monitoring gets harder."),
      ("Anthropic announced Claude 5.6 kills guaranteed JSON outputs", "notebookcheck.net", nil),
      ("\"I know better than you\": testing how 15 LLMs override instructions", "arxiv.org", nil),
      ("Dory2.0 4B: a looped language model that teaches itself", "research.nvidia.com", nil),
      ("Decoding Anthropic's cryptography disclosure", "symbolic.software", nil),
    ]
    let rows: [WidgetHeadline] = (lang == .vi ? vi : en).enumerated().map { index, row in
      WidgetHeadline(id: "0000000\(index + 1)", title: row.0, preview: row.2, source: row.1)
    }
    return WidgetCardContent(
      timeline: .news, headlines: WidgetWindow.slice(rows, index: position, count: 6),
      edition: WidgetEdition(lang: lang, date: "2026-12-23", updatedAt: now, count: 136), position: position, total: 6,
      now: now)
  }

  private static let papers = WidgetCardContent(
    timeline: .papers,
    headlines: [
      WidgetHeadline(
        id: "p1", title: "Các nhóm agent tự quản đạt được trí tuệ tập thể",
        preview: "Trong nhóm tự quản, agent nào cũng được mời thêm hoặc cho nghỉ thành viên.", source: "arxiv.org",
        date: "2026-12-23"),
      WidgetHeadline(id: "p2", title: "Suy luận dài hơn không phải lúc nào cũng tốt hơn", date: "2026-12-22"),
      WidgetHeadline(id: "p3", title: "Bộ nhớ theo tầng cho agent chạy nhiều ngày", date: "2026-12-21"),
      WidgetHeadline(id: "p4", title: "Đo độ tin cậy của LLM khi chấm bài", date: "2026-12-20"),
    ],
    edition: WidgetEdition(lang: .vi, date: "2026-12-23", updatedAt: now), now: now)

  private static let models = WidgetCardContent(
    timeline: .models,
    headlines: [
      WidgetHeadline(
        id: "m1", title: "Claude Opus 5.6", source: "Anthropic", date: "2026-12-22", logo: "x", kind: "API", score: 65),
      WidgetHeadline(id: "m2", title: "Claude Sonnet 5.6", source: "Anthropic", date: "2026-12-22", kind: "API"),
      WidgetHeadline(
        id: "m3", title: "Voxtral Mini Transcribe 3.1", source: "mistralai", date: "2026-12-21", kind: "API"),
      WidgetHeadline(id: "m4", title: "Kimi K3.2 Flash", source: "Kimi", date: "2026-12-21", kind: "API"),
      WidgetHeadline(
        id: "m5", title: "INTELLECT-4", source: "PrimeIntellect", date: "2026-12-19", kind: "Open Weight"),
      WidgetHeadline(id: "m6", title: "SubQ Savant 1.5", source: "Subquadratic", date: "2026-12-21", kind: "API"),
    ],
    edition: WidgetEdition(lang: .vi, updatedAt: now), now: now)
}
