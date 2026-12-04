import Testing
import UIKit

@testable import AIDRKit

/// A long real headline fits the card whole at its smallest size, in every
/// aspect: the share image never cuts the story's title.
struct ShareCardHeadlineTests {
  static let english =
    "Google launches Gemini 4 Live, saying it is 3x+ faster than Gemini 3.8 Live, and Gemini 4 Live Translate, which cuts initial translation latency nearly in half"
  static let vietnamese =
    "Google ra mắt Gemini 4 Live nhanh hơn 3 lần so với Gemini 3.8 Live và Gemini 4 Live Translate giúp giảm gần một nửa độ trễ dịch ban đầu"

  /// Lines `text` takes on the card at the headline's smallest size, measured
  /// with the font, tracking and line spacing the card draws it with.
  func lines(_ text: String, aspect: ShareCardAspect) -> Int {
    let style = ShareCardStyle()
    let width = aspect.size.width - 2 * CGFloat(style.padding) - 36
    let size = aspect.headlineSize * CGFloat(style.headlineScale) * ShareCardAspect.headlineMinimumScale
    let font = UIFont.systemFont(ofSize: size, weight: .semibold)
    let paragraph = NSMutableParagraphStyle()
    paragraph.lineSpacing = 1
    let measured = NSAttributedString(
      string: text, attributes: [.font: font, .kern: -0.4, .paragraphStyle: paragraph]
    ).boundingRect(
      with: CGSize(width: width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin], context: nil)
    return Int((measured.height / (font.lineHeight + 1)).rounded(.up))
  }

  @Test func aLongHeadlineFitsEveryAspect() {
    for aspect in ShareCardAspect.allCases {
      for text in [Self.english, Self.vietnamese] {
        #expect(lines(text, aspect: aspect) <= aspect.headlineLines, "\(aspect) cuts: \(text.prefix(30))")
      }
    }
  }

  @Test func nineBySixteenGivesTheHeadlineMoreLinesThanTheFeedPost() {
    #expect(ShareCardAspect.story.headlineLines > ShareCardAspect.portrait.headlineLines)
    #expect(ShareCardAspect.headlineMinimumScale < 1)
  }
}
