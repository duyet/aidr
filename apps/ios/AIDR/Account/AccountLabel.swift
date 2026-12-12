import Foundation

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
