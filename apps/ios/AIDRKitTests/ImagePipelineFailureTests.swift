@testable import AIDRKit
import Foundation
import Testing

struct ImagePipelineFailureTests {
  @Test func aPictureThatIsGoneOrSlowIsRemembered() {
    for code in [URLError.Code.timedOut, .cannotFindHost, .cannotConnectToHost, .badServerResponse] {
      #expect(ImagePipeline.isPictureFailure(URLError(code)), "\(code.rawValue)")
    }
  }

  @Test func lowDataModeIsNotAFailureOfThePicture() {
    #expect(!ImagePipeline.isPictureFailure(URLError(.notConnectedToInternet)))
    #expect(!ImagePipeline.isPictureFailure(URLError(.cancelled)))
  }
}
