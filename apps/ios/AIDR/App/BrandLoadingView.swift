import AIDRKit
import SwiftUI

struct BrandLoadingView: View {
  let lang: Lang
  @State private var dimmed = false

  var body: some View {
    BrandMark(size: 72, dotOpacity: dimmed ? 0.2 : 1)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .ignoresSafeArea()
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(lang == .vi ? "Đang tải" : "Loading")
      .accessibilityIdentifier("brand-loading")
      .onAppear {
        guard Motion.enabled else { return }
        withAnimation(.easeInOut(duration: 0.7).repeatForever(autoreverses: true)) { dimmed = true }
      }
  }
}
