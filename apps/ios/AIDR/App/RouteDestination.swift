import AIDRKit
import SwiftUI

struct RouteDestination: View {
  let route: Route
  let lang: Lang
  @Environment(AppState.self) private var appState
  @Environment(\.storyZoom) private var zoom
  @Environment(\.routePresence) private var presence

  var body: some View {
    destination
      // The Archive tab hides its segment bar while a page is pushed.
      .onAppear { presence?.count += 1 }
      .onDisappear { presence?.count = max(0, (presence?.count ?? 0) - 1) }
  }

  @ViewBuilder private var destination: some View {
    switch route {
    // The story screen keeps the list it opened in; a later list does not move it.
    case .story(let id): story(id)
    case .notifiedStory(let id): story(id).environment(\.storySurface, .notification)
    case .day(let date): DayScreen(date: date, lang: lang)
    case .week(let id): WeekScreen(week: id, lang: lang)
    case .paper(let date): PaperScreen(date: date, lang: lang)
    // Story titles are per language: a language switch starts the screen over.
    case .models: ModelReleasesScreen(lang: lang).id(lang)
    case .modelRelease(let id): ModelReleaseScreen(id: id, lang: lang).id(lang)
    }
  }

  @ViewBuilder private func story(_ id: String) -> some View {
    let screen = StoryScreen(id: id, lang: lang, list: appState.storyIDs)
    if let zoom, StoryZoom.enabled {
      screen.navigationTransition(.zoom(sourceID: id, in: zoom))
    } else {
      screen
    }
  }
}

extension View {
  /// Attach once inside each tab's NavigationStack.
  func routeDestinations(lang: Lang) -> some View {
    navigationDestination(for: Route.self) { RouteDestination(route: $0, lang: lang) }
  }
}
