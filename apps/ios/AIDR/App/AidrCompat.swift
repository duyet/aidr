import SwiftUI

enum ReadingMeasure {
  /// Story text, and every other reading page. Matches `StoryScreen`'s column.
  static let column: CGFloat = 680
  /// Cards, not text: three across on a wide iPad.
  static let cards: CGFloat = 1000
}

enum AidrGlass {
  case regular
  case regularInteractive
  case tinted(Color, interactive: Bool)
}

extension View {
  @ViewBuilder
  func aidrGlass<S: InsettableShape>(_ kind: AidrGlass, in shape: S) -> some View {
    if #available(iOS 26, *) {
      switch kind {
      case .regular:
        self.glassEffect(.regular, in: shape)
      case .regularInteractive:
        self.glassEffect(.regular.interactive(), in: shape)
      case .tinted(let color, true):
        self.glassEffect(.regular.tint(color).interactive(), in: shape)
      case .tinted(let color, false):
        self.glassEffect(.regular.tint(color), in: shape)
      }
    } else {
      self.background(.ultraThinMaterial, in: shape)
    }
  }

  @ViewBuilder
  func aidrGlassButton(prominent: Bool = false) -> some View {
    if #available(iOS 26, *) {
      if prominent {
        self.buttonStyle(.glassProminent)
      } else {
        self.buttonStyle(.glass)
      }
    } else if prominent {
      self.buttonStyle(.borderedProminent)
    } else {
      self.buttonStyle(.bordered)
    }
  }

  @ViewBuilder
  func aidrSearchToolbar() -> some View {
    if #available(iOS 26, *) {
      self.searchToolbarBehavior(.minimize)
    } else {
      self
    }
  }

  /// iOS 27 draws a hard blurred band behind the top bar. Here the page runs under the bar's glass buttons instead.
  @ViewBuilder
  func aidrClearTopBar() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .top)
        .toolbarBackgroundVisibility(.hidden, for: .navigationBar)
    } else {
      self
    }
  }

  @ViewBuilder
  func aidrNoTabBarBand() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .bottom)
    } else {
      self
    }
  }

  /// A reading column on iPad, the same 680 pt the story page already uses. A phone is narrower, so this changes nothing there.
  func aidrReadingColumn(fills: Bool = false, width: CGFloat = ReadingMeasure.column) -> some View {
    frame(maxWidth: width, maxHeight: fills ? .infinity : nil, alignment: .topLeading)
      .frame(maxWidth: .infinity, maxHeight: fills ? .infinity : nil, alignment: fills ? .top : .center)
  }

  /// Settings on iPad uses a form sheet. A phone keeps the sheet it already has.
  func aidrFormSheet() -> some View {
    modifier(FormSheetModifier())
  }

  /// A medium sheet is a small card on a wide iPad. Open it large there.
  func aidrSheet(compact: Set<PresentationDetent>) -> some View {
    modifier(SheetDetentModifier(compact: compact))
  }

  @ViewBuilder
  func aidrTabBarMinimize(pinned: Bool) -> some View {
    if #available(iOS 26, *) {
      self.tabBarMinimizeBehavior(pinned ? .never : .onScrollDown)
    } else {
      self
    }
  }
}

extension ToolbarContent {
  @ToolbarContentBuilder
  func aidrHiddenSharedBackground(_ hidden: Bool = true) -> some ToolbarContent {
    if #available(iOS 26, *) {
      self.sharedBackgroundVisibility(hidden ? .hidden : .automatic)
    } else {
      self
    }
  }
}

private struct SheetDetentModifier: ViewModifier {
  var compact: Set<PresentationDetent>
  @Environment(\.horizontalSizeClass) private var widthClass

  func body(content: Content) -> some View {
    content.presentationDetents(widthClass == .regular ? [.large] : compact)
  }
}

private struct FormSheetModifier: ViewModifier {
  @Environment(\.horizontalSizeClass) private var widthClass

  func body(content: Content) -> some View {
    if widthClass == .regular {
      content.presentationSizing(.form)
    } else {
      content
    }
  }
}

struct AidrGlassGroup<Content: View>: View {
  var spacing: CGFloat
  @ViewBuilder var content: () -> Content

  var body: some View {
    if #available(iOS 26, *) {
      GlassEffectContainer(spacing: spacing, content: content)
    } else {
      content()
    }
  }
}
