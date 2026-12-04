@testable import AIDRKit
import Foundation
import Testing

/// Which errors the picture failure memory keeps for ten minutes: only ones about the
/// picture. Low Data Mode, a lost connection and a cancel say nothing about it, so the
/// same picture loads once the reader may use the network for it.
struct ImagePipelineFailureTests {
  @Test func aPictureThatIsGoneOrSlowIsRemembered() {
    for code in [URLError.Code.timedOut, .cannotFindHost, .cannotConnectToHost, .badServerResponse] {
      #expect(ImagePipeline.isPictureFailure(URLError(code)), "\(code.rawValue)")
    }
  }

  @Test func lowDataModeIsNotAFailureOfThePicture() {
    // A denied constrained request arrives as notConnectedToInternet, with the reason in its userInfo.
    #expect(!ImagePipeline.isPictureFailure(URLError(.notConnectedToInternet)))
    #expect(!ImagePipeline.isPictureFailure(URLError(.cancelled)))
  }
}
