import AIDRKit
import SwiftUI

struct RouteDestination: View {
  let route: Route
  let lang: Lang
  @Environment(AppState.self) private var appState

  var body: some View {
    switch route {
    // The story screen keeps the list it opened in; a later list does not move it.
    case .story(let id): StoryScreen(id: id, lang: lang, list: appState.storyIDs)
    case .tag(let name): TagScreen(name: name, lang: lang)
    case .day(let date): DayScreen(date: date, lang: lang)
    case .week(let id): WeekScreen(week: id, lang: lang)
    }
  }
}

extension View {
  /// Attach once inside each tab's NavigationStack.
  func routeDestinations(lang: Lang) -> some View {
    navigationDestination(for: Route.self) { RouteDestination(route: $0, lang: lang) }
  }
}
