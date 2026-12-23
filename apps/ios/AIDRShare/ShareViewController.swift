import AIDRKit
import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
  private let status = UILabel()
  private let done = UIButton(type: .system)
  private var closed = false
  private let vi = Locale.preferredLanguages.first?.hasPrefix("vi") == true

  override func viewDidLoad() {
    super.viewDidLoad()
    preferredContentSize = CGSize(width: 0, height: 180)
    view.backgroundColor = .systemBackground
    status.font = .preferredFont(forTextStyle: .body)
    status.adjustsFontForContentSizeCategory = true
    status.textAlignment = .center
    status.numberOfLines = 0
    status.text = vi ? "Đang gửi." : "Sending."
    done.setTitle(vi ? "Xong" : "Done", for: .normal)
    done.titleLabel?.font = .preferredFont(forTextStyle: .headline)
    done.addAction(UIAction { [weak self] _ in self?.finish() }, for: .touchUpInside)
    let stack = UIStackView(arrangedSubviews: [status, done])
    stack.axis = .vertical
    stack.alignment = .fill
    stack.spacing = 24
    stack.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
      stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
    Task { await deliver() }
  }

  private func deliver() async {
    guard let shared = await offer() else {
      show(vi ? "Nội dung này không có đường dẫn." : "There is no link here.")
      return
    }
    // No App Group: this id lives in the extension's defaults, not the app's.
    let result = await ContributeClient.live.send(
      url: shared.url, title: shared.title, anonymousID: AnonymousInstallID.current(), token: nil,
      origin: "ios.share")
    show(line(for: result))
  }

  /// The link plus the title the sharing app already knows (Safari sends the
  /// page title). The server crawls the page when the title is missing.
  private func offer() async -> (url: URL, title: String?)? {
    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    var urls: [String] = []
    var texts: [String] = []
    var titles: [String] = items.compactMap { $0.attributedTitle?.string }
    for provider in providers {
      if let value = await load(provider, conformingTo: .url) { urls.append(value) }
    }
    for provider in providers {
      if let value = await load(provider, conformingTo: .plainText) {
        texts.append(value)
      } else if let value = await load(provider, conformingTo: .text) {
        texts.append(value)
      } else if let titleType = UTType("public.title"), let value = await load(provider, conformingTo: titleType) {
        titles.append(value)
      }
    }
    guard let url = ContributeLink.choose(urls: urls, texts: texts) else { return nil }
    let title = titles
      .map { $0.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespacesAndNewlines) }
      .first { !$0.isEmpty }
    return (url, title)
  }

  private func load(_ provider: NSItemProvider, conformingTo parent: UTType) async -> String? {
    let type = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: parent) == true }
    guard let type else { return nil }
    do {
      return text(from: try await provider.loadItem(forTypeIdentifier: type, options: nil))
    } catch {
      return nil
    }
  }

  private func text(from item: Any) -> String? {
    if let url = item as? URL { return url.absoluteString }
    if let text = item as? String { return text }
    if let data = item as? Data { return String(data: data, encoding: .utf8) }
    return nil
  }

  private func line(for result: ContributionResult) -> String {
    switch result {
    case .sent:
      vi ? "Đã gửi. AI;DR sẽ đọc tin này." : "Sent. AI;DR will read it."
    case .rejected(let code) where code == "already_submitted":
      vi ? "AI;DR đã có tin này. Bạn không cần gửi lại." : "AI;DR already has this story. You don't need to send it again."
    case .rejected(let code) where code == "rate_limited":
      vi ? "Bạn gửi hơi nhiều. Thử lại sau." : "That's a lot of links. Try again later."
    default:
      vi ? "Chưa gửi được. Kiểm tra mạng rồi thử lại." : "Couldn't send it. Check your connection and try again."
    }
  }

  private func show(_ text: String) {
    guard !closed else { return }
    status.text = text
  }

  private func finish() {
    guard !closed else { return }
    closed = true
    extensionContext?.completeRequest(returningItems: nil)
  }
}
