import AIDRKit

/// The pages a reader opens from the topic sheet and Settings > Interests,
/// next to the interests that cover them (Papers & research, Models & releases).
enum DailyPick: String, CaseIterable, Identifiable {
  case paper, models

  var id: String { rawValue }

  var route: Route {
    switch self {
    case .paper: .paper(date: nil)
    case .models: .models
    }
  }

  func title(_ lang: Lang) -> String {
    switch self {
    case .paper: lang.pick("Paper trong ngày", "Paper of the day")
    case .models: lang.pick("Model mới ra mắt", "Model releases")
    }
  }

  var symbol: String {
    switch self {
    case .paper: "doc.text.magnifyingglass"
    case .models: "cube.transparent"
    }
  }
}
