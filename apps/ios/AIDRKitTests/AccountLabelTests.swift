import Testing

@testable import AIDR

/// Settings > Account names a signed-in reader by what Clerk knows about them.
struct AccountLabelTests {
  @Test func fullNameLeadsWithTheEmailUnderIt() {
    let label = AccountLabel(firstName: "Duy", lastName: "Le", username: "reader", email: "reader@example.com")
    #expect(label == AccountLabel(firstName: "Duy", lastName: "Le", username: nil, email: "reader@example.com"))
    #expect(label?.title == "Duy Le")
    #expect(label?.subtitle == "reader@example.com")
  }

  @Test func usernameStandsInForAMissingName() {
    let label = AccountLabel(firstName: nil, lastName: "  ", username: "reader", email: "reader@example.com")
    #expect(label?.title == "reader")
    #expect(label?.subtitle == "reader@example.com")
  }

  @Test func anEmailOnlyAccountShowsTheEmailOnce() {
    let label = AccountLabel(firstName: "", lastName: nil, username: nil, email: " reader@example.com ")
    #expect(label?.title == "reader@example.com")
    #expect(label?.subtitle == nil, "the email is not repeated under itself")
  }

  @Test func oneNamePartIsEnough() {
    #expect(AccountLabel(firstName: nil, lastName: "Le", username: nil, email: nil)?.title == "Le")
  }

  @Test func nothingKnownLeavesTheGenericLabel() {
    #expect(AccountLabel(firstName: nil, lastName: " ", username: "", email: nil) == nil)
  }
}
