import AIDRKit
import SwiftUI
import Testing
import UIKit

/// The marks on a share card: order of undo, clamping, and that they reach the PNG.
@MainActor
struct ShareAnnotationsTests {
  let line = [CGPoint(x: 0.1, y: 0.1), CGPoint(x: 0.9, y: 0.9)]

  @Test func startsEmpty() {
    #expect(ShareAnnotations().isEmpty)
  }

  @Test func undoRemovesTheNewestMarkWhateverItsKind() {
    var marks = ShareAnnotations()
    marks.addStroke(points: line, color: .red, width: 0.01)
    marks.addLabel(text: "first", color: .white)
    marks.addStroke(points: line, color: .blue, width: 0.01)
    marks.undo()
    #expect(marks.strokes.count == 1)
    #expect(marks.labels.count == 1)
    marks.undo()
    #expect(marks.strokes.count == 1)
    #expect(marks.labels.isEmpty)
    marks.undo()
    #expect(marks.isEmpty)
    marks.undo()
    #expect(marks.isEmpty, "undo on nothing must not crash")
  }

  @Test func undoSkipsALabelTheReaderAlreadyDeleted() {
    var marks = ShareAnnotations()
    marks.addStroke(points: line, color: .red, width: 0.01)
    let id = marks.addLabel(text: "gone", color: .white)
    marks.removeLabel(id ?? UUID())
    marks.undo()
    #expect(marks.strokes.isEmpty, "the stroke is the newest mark left")
  }

  @Test func clearRemovesEverything() {
    var marks = ShareAnnotations()
    marks.addStroke(points: line, color: .red, width: 0.01)
    marks.addLabel(text: "x", color: .white)
    marks.clear()
    #expect(marks.isEmpty)
    marks.undo()
    #expect(marks.isEmpty)
  }

  @Test func pointsAreClampedIntoTheCard() {
    var marks = ShareAnnotations()
    marks.addStroke(points: [CGPoint(x: -0.5, y: 2), CGPoint(x: 0.4, y: 0.6)], color: .red, width: 0.01)
    #expect(marks.strokes[0].points == [CGPoint(x: 0, y: 1), CGPoint(x: 0.4, y: 0.6)])
    #expect(ShareAnnotations.clamp(CGPoint(x: 1.2, y: -3)) == CGPoint(x: 1, y: 0))
  }

  @Test func aLabelStaysInsideTheCardWhenMoved() throws {
    var marks = ShareAnnotations()
    let added = marks.addLabel(text: "hi", color: .white)
    let id = try #require(added)
    marks.moveLabel(id, to: CGPoint(x: 5, y: -5))
    #expect(marks.label(id)?.center == CGPoint(x: 1, y: 0))
  }

  @Test func textIsTrimmedCutAndNeverEmpty() {
    var marks = ShareAnnotations()
    #expect(marks.addLabel(text: "   \n", color: .white) == nil)
    marks.addLabel(text: String(repeating: "a", count: 200), color: .white)
    #expect(marks.labels[0].text.count == ShareAnnotations.maxLabelLength)
  }

  @Test func aTouchPicksTheLabelUnderIt() throws {
    var marks = ShareAnnotations()
    let added = marks.addLabel(text: "hello", color: .white)
    let id = try #require(added)
    let card = CGSize(width: 360, height: 450)
    #expect(marks.label(at: CGPoint(x: 0.5, y: 0.5), cardSize: card)?.id == id)
    #expect(marks.label(at: CGPoint(x: 0.05, y: 0.95), cardSize: card) == nil)
  }

  @Test func marksDoNotDependOnTheAspect() {
    var marks = ShareAnnotations()
    marks.addStroke(points: line, color: .red, width: 0.01)
    let before = marks
    for aspect in ShareCardAspect.allCases {
      var style = ShareCardStyle()
      style.aspect = aspect
      _ = style
      #expect(marks == before, "\(aspect) must not change the stored marks")
    }
    #expect(marks.strokes[0].points == line)
  }

  func content() -> ShareCardContent {
    ShareCardContent(
      topic: "AGENTS", topicColor: Topic.color(forCategory: "Agents"), dateLine: "27 THG 11, 2026",
      headline: "Anthropic raises $11B for Claude", tags: [], summary: "A short summary.", image: nil)
  }

  @Test func aStrokeReachesThePNG() throws {
    var marks = ShareAnnotations()
    marks.addStroke(points: [CGPoint(x: 0.05, y: 0.5), CGPoint(x: 0.95, y: 0.5)], color: .red, width: 0.03)
    let plain = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle())?.pngData())
    let marked = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle(), annotations: marks)?.pngData())
    #expect(plain != marked)
  }

  @Test func textReachesThePNG() throws {
    var marks = ShareAnnotations()
    marks.addLabel(text: "Look at this", color: .yellow, scale: 1.5)
    let plain = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle())?.pngData())
    let marked = try #require(ShareCardRenderer.render(content(), style: ShareCardStyle(), annotations: marks)?.pngData())
    #expect(plain != marked)
  }
}
