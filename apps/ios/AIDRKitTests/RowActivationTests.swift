@testable import AIDRKit
import Testing

struct RowActivationTests {
  @Test func aShortPressOpensAndAHoldDoesNot() {
    #expect(RowActivation.opens(held: 0))
    #expect(RowActivation.opens(held: 0.2))
    #expect(!RowActivation.opens(held: RowActivation.menuHold))
    #expect(!RowActivation.opens(held: 2))
  }
}
