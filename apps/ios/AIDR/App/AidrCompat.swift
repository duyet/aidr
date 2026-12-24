import SwiftUI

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

  /// A reading column on iPad. A phone is narrower than 720, so this changes nothing there.
  func aidrReadingColumn(fills: Bool = false) -> some View {
    frame(maxWidth: 720, maxHeight: fills ? .infinity : nil, alignment: .topLeading)
      .frame(maxWidth: .infinity, maxHeight: fills ? .infinity : nil, alignment: fills ? .top : .center)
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
