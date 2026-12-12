import Foundation

/// The words of the taste test and of "Why this story?", one language at a
/// time: English and Vietnamese never stand in for each other
/// (plans/personalization-2026-12.md sections 4.2, 4.3 and 5.5).
public enum TasteCopy {
  /// "Eight stories from today. Like the ones you'd read, hide the ones you wouldn't."
  public static func lead(count: Int, lang: Lang) -> String {
    let words = lang == .vi ? ["Sáu", "Bảy", "Tám", "Chín", "Mười"] : ["Six", "Seven", "Eight", "Nine", "Ten"]
    let number = (6...10).contains(count) ? words[count - 6] : "\(count)"
    return lang == .vi
      ? "\(number) tin hôm nay. Thích tin bạn sẽ đọc, ẩn tin bạn sẽ bỏ qua."
      : "\(number) stories from today. Like the ones you'd read, hide the ones you wouldn't."
  }

  /// "You lean toward Chips & infra and AI safety. Policy & law, not so much."
  /// Nil when the read holds no topic.
  public static func sentence(_ read: TasteRead, lang: Lang) -> String? {
    var parts: [String] = []
    if !read.more.isEmpty {
      let names = list(read.more.map { $0.title(lang) }, lang)
      parts.append(lang == .vi ? "Bạn nghiêng về \(names)." : "You lean toward \(names).")
    }
    if !read.less.isEmpty {
      let names = list(read.less.map { $0.title(lang) }, lang)
      parts.append(lang == .vi ? "\(names) thì ít thôi." : "\(names), not so much.")
    }
    return parts.isEmpty ? nil : parts.joined(separator: " ")
  }

  /// The one line "Why this story?" shows for where a story sits.
  public static func why(_ reason: TasteReason, lang: Lang) -> String {
    switch reason {
    case .top:
      return lang == .vi ? "Tin đầu hôm nay. Ai cũng thấy ở vị trí này." : "A top story today. Everyone sees it here."
    case .picked(let topic):
      return lang == .vi ? "Bạn theo dõi \(topic.title(lang))." : "You follow \(topic.title(lang))."
    case .learned(let key, let tier):
      let name = keyName(key, lang)
      if tier == .less {
        return lang == .vi
          ? "Xếp thấp hơn vì bạn muốn bớt tin về \(name)." : "Lower down because you asked for less on \(name)."
      }
      return lang == .vi
        ? "Bạn hay thích hoặc mở tin về \(name)." : "You've liked or opened stories on \(name)."
    case .explore:
      return lang == .vi
        ? "Ngoài chủ đề của bạn, để bạn không bỏ lỡ phần còn lại."
        : "From outside your topics, so you don't miss the rest."
    case .rank:
      return lang == .vi ? "Theo thứ tự hôm nay." : "In today's order."
    }
  }

  /// A topic by its name in `lang`; a tag or a source as the feed spells it.
  static func keyName(_ key: String, _ lang: Lang) -> String {
    let name = String(key.dropFirst(2))
    guard key.hasPrefix("t:") else { return name }
    return ReaderInterest(rawValue: name)?.title(lang) ?? name
  }

  /// English joins the last two with "and"; Vietnamese lists with commas.
  private static func list(_ names: [String], _ lang: Lang) -> String {
    guard lang == .en, names.count > 1 else { return names.joined(separator: ", ") }
    return names.dropLast().joined(separator: ", ") + " and " + names[names.count - 1]
  }
}
