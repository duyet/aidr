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
      .onAppear { presence?.count += 1 }
      .onDisappear { presence?.count = max(0, (presence?.count ?? 0) - 1) }
  }

  @ViewBuilder private var destination: some View {
    switch route {
    case .story(let id): story(id)
    case .notifiedStory(let id): story(id).environment(\.storySurface, .notification)
    case .day(let date): DayScreen(date: date, lang: lang)
    case .week(let id): WeekScreen(week: id, lang: lang)
    case .paper(let date): PaperScreen(date: date, lang: lang)
    case .paperListing(let paper): PaperListingScreen(paper: paper, lang: lang)
    case .search(let query): SearchQueryScreen(query: query, lang: lang)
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
  func routeDestinations(lang: Lang) -> some View {
    navigationDestination(for: Route.self) { RouteDestination(route: $0, lang: lang) }
  }
}
