import SwiftUI
import Testing
import UIKit

@testable import AIDRKit

@MainActor
struct PageSnapshotTests {
  @Test func theImageIsTheScreenSizeAtTheScreenScale() throws {
    let image = try #require(PageSnapshot.render(Color.red, size: CGSize(width: 100, height: 200), scale: 3))
    #expect(image.size == CGSize(width: 100, height: 200))
    #expect(image.scale == 3)
    #expect(image.cgImage?.width == 300)
    #expect(image.cgImage?.height == 600)
  }

  @Test func theContentIsDrawn() throws {
    let red = try #require(PageSnapshot.render(Color.red, size: CGSize(width: 40, height: 40), scale: 2)?.pngData())
    let blue = try #require(PageSnapshot.render(Color.blue, size: CGSize(width: 40, height: 40), scale: 2)?.pngData())
    #expect(red != blue)
  }

  @Test func anEmptySizeRendersNothing() {
    #expect(PageSnapshot.render(Color.red, size: .zero, scale: 3) == nil)
  }
}
