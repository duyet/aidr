import SwiftUI

/// Liquid Glass on iOS 26. A material fill on iOS 18 through 25, so the same
/// control still reads on older phones.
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

  /// A story picture under the navigation bar stays sharp: iOS 26 would blur
  /// the top edge of the scroll view behind the bar.
  @ViewBuilder
  func aidrHeroUnderBar(_ on: Bool) -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(on, for: .top)
    } else {
      self
    }
  }

  /// No band behind the tab bar: lists scroll straight under the glass, with
  /// no edge effect that blurs or paints over the last rows, also while the
  /// bar tucks away. Before iOS 26 the bar is the system material.
  @ViewBuilder
  func aidrNoTabBarBand() -> some View {
    if #available(iOS 26, *) {
      self.scrollEdgeEffectHidden(true, for: .bottom)
    } else {
      self
    }
  }

  /// The list tabs tuck the bar while scrolling. The brief pins it, because
  /// that tab already scrolls vertically. Older than iOS 26 keeps the bar put.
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
  func aidrHiddenSharedBackground() -> some ToolbarContent {
    if #available(iOS 26, *) {
      self.sharedBackgroundVisibility(.hidden)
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
