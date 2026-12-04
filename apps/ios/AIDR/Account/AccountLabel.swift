import Foundation

/// What the Account section shows for a signed-in reader: the full name, else
/// the username, else the email, with the email under it when it is not
/// already the title. Plain strings, so it is testable without Clerk.
struct AccountLabel: Equatable {
  let title: String
  let subtitle: String?

  init?(firstName: String?, lastName: String?, username: String?, email: String?) {
    func clean(_ value: String?) -> String? {
      guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else { return nil }
      return trimmed
    }
    let fullName = [clean(firstName), clean(lastName)].compactMap { $0 }.joined(separator: " ")
    let email = clean(email)
    guard let title = clean(fullName) ?? clean(username) ?? email else { return nil }
    self.title = title
    subtitle = email == title ? nil : email
  }
}
