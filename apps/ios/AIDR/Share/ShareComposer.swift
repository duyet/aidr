import AIDRKit
import PhotosUI
import SwiftUI
import UIKit

/// "Share as image": the story card on a background of your choice, drawn
/// live, and rendered to a 3x PNG for the share sheet (Save Image included).
struct ShareComposer: View {
  let content: ShareCardContent
  let lang: Lang

  @Environment(\.dismiss) private var dismiss
  @State private var style: ShareCardStyle
  /// The reader's own background photo, from `ShareCardMemory`.
  @State private var custom: UIImage?
  /// Bumps when the photo is replaced, so the PNG is drawn again.
  @State private var customVersion = 0
  @State private var picking = false
  @State private var pick: PhotosPickerItem?
  @State private var importFailed = false
  @State private var rendered: ShareCardImage?
  @State private var renderedPreview: UIImage?

  private let memory = ShareCardMemory.live

  /// Opens on the last background and sliders the reader used.
  init(content: ShareCardContent, lang: Lang) {
    self.content = content
    self.lang = lang
    let memory = ShareCardMemory.live
    _style = State(initialValue: memory.restore(hasStoryImage: content.image != nil))
    _custom = State(initialValue: memory.hasCustom ? memory.customImage() : nil)
  }

  private var backgrounds: [ShareCardBackground] {
    ShareCardPalette.backgrounds(withBlur: content.image != nil, withCustom: custom != nil)
  }

  private var lastPhoto: ShareCardBackground? {
    ShareCardPalette.photos.last.map { ShareCardBackground.photo($0.id) }
  }

  /// The content with the reader's photo, for the preview and the PNG.
  private var cardContent: ShareCardContent {
    var out = content
    out.custom = custom
    return out
  }

  private struct RenderKey: Equatable {
    let style: ShareCardStyle
    let customVersion: Int
  }

  var body: some View {
    NavigationStack {
      GeometryReader { proxy in
        preview(in: proxy.size)
      }
      .background(Palette.muted)
      .safeAreaInset(edge: .bottom) { controls }
      .navigationTitle(lang == .vi ? "Chia sẻ ảnh" : "Share as image")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button {
            dismiss()
          } label: {
            Image(systemName: "xmark")
          }
          .accessibilityLabel(lang == .vi ? "Đóng" : "Close")
          .accessibilityIdentifier("share-close")
        }
        ToolbarItem(placement: .confirmationAction) { shareButton }
      }
    }
    .task(id: RenderKey(style: style, customVersion: customVersion)) { await render() }
    .onChange(of: style) { _, new in memory.save(new) }
    .photosPicker(isPresented: $picking, selection: $pick, matching: .images)
    .onChange(of: pick) { _, item in
      guard let item else { return }
      pick = nil
      Task { await importPhoto(item) }
    }
    .alert(
      lang == .vi ? "Không dùng được ảnh này" : "Couldn’t use that photo", isPresented: $importFailed
    ) {
      Button("OK", role: .cancel) {}
    }
    .presentationDetents([.large])
    .presentationDragIndicator(.visible)
  }

  // MARK: Preview

  private func preview(in available: CGSize) -> some View {
    let size = style.aspect.size
    let room = CGSize(width: available.width - 2 * Spacing.xl, height: available.height - 2 * Spacing.lg)
    let scale = max(min(room.width / size.width, room.height / size.height), 0.1)
    return ShareCardView(content: cardContent, style: style)
      .frame(width: size.width, height: size.height)
      .scaleEffect(scale)
      .frame(width: size.width * scale, height: size.height * scale)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .animation(.snappy, value: style.aspect)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(lang == .vi ? "Xem trước thẻ chia sẻ" : "Share card preview")
      .accessibilityIdentifier("share-preview")
  }

  // MARK: Controls

  private var controls: some View {
    VStack(spacing: Spacing.md) {
      Picker(lang == .vi ? "Tỷ lệ" : "Aspect", selection: $style.aspect) {
        ForEach(ShareCardAspect.allCases) { aspect in
          Text(aspect.label).tag(aspect)
        }
      }
      .pickerStyle(.segmented)
      .accessibilityIdentifier("share-aspect")

      ScrollViewReader { proxy in
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(spacing: 14) {
            ForEach(backgrounds, id: \.self) { background in
              swatch(background)
                .id(background)
              if background == lastPhoto, custom == nil {
                addSwatch
              }
            }
          }
          .padding(.vertical, 8)
        }
        // The selection ring sits 5 pt outside its swatch: the margin keeps
        // the first and the last swatch whole at the ends of the row.
        .contentMargins(.horizontal, 12, for: .scrollContent)
        .onAppear { proxy.scrollTo(style.background, anchor: .center) }
      }

      HStack(spacing: Spacing.lg) {
        slider(lang == .vi ? "Lề" : "Padding", value: $style.padding, range: ShareCardStyle.paddingRange)
        slider(lang == .vi ? "Bo góc" : "Radius", value: $style.cornerRadius, range: ShareCardStyle.radiusRange)
        slider(lang == .vi ? "Bóng" : "Shadow", value: $style.shadow, range: ShareCardStyle.shadowRange)
      }

      HStack(spacing: Spacing.lg) {
        slider(lang == .vi ? "Cỡ tiêu đề" : "Heading size", value: $style.headlineScale, range: ShareCardStyle.textScaleRange)
          .accessibilityIdentifier("share-headline-size")
        slider(lang == .vi ? "Cỡ nội dung" : "Text size", value: $style.summaryScale, range: ShareCardStyle.textScaleRange)
          .accessibilityIdentifier("share-summary-size")
      }
    }
    .padding(Spacing.lg)
    .aidrGlass(.regular, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
    .padding(.horizontal, Spacing.md)
    .padding(.bottom, Spacing.xs)
  }

  /// "+" opens the system photo picker, which runs out of process: no
  /// photo-library permission is asked.
  private var addSwatch: some View {
    Button {
      picking = true
    } label: {
      Image(systemName: "plus")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(Palette.foreground)
        .frame(width: 34, height: 34)
        .background(Palette.muted, in: Circle())
        .overlay(Circle().strokeBorder(Palette.border, style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
    }
    .buttonStyle(.plain)
    .accessibilityLabel(lang == .vi ? "Thêm ảnh từ thư viện" : "Add a photo from your library")
    .accessibilityIdentifier("share-bg-add")
  }

  /// The reader's own photo carries a menu (long-press, or the VoiceOver actions) to replace or remove it.
  @ViewBuilder private func swatch(_ background: ShareCardBackground) -> some View {
    if background == .custom {
      swatchButton(background)
        .contextMenu {
          Button(lang == .vi ? "Đổi ảnh" : "Replace photo", systemImage: "photo") { picking = true }
          Button(lang == .vi ? "Xóa ảnh" : "Remove photo", systemImage: "trash", role: .destructive) { removeCustom() }
        }
        .accessibilityAction(named: lang == .vi ? "Đổi ảnh" : "Replace photo") { picking = true }
        .accessibilityAction(named: lang == .vi ? "Xóa ảnh" : "Remove photo") { removeCustom() }
    } else {
      swatchButton(background)
    }
  }

  private func swatchButton(_ background: ShareCardBackground) -> some View {
    let selected = style.background == background
    return Button {
      style.background = background
    } label: {
      swatchFill(background)
        .frame(width: 34, height: 34)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(Palette.border, lineWidth: 1))
        .overlay {
          if selected {
            Circle().strokeBorder(Palette.foreground, lineWidth: 2.5).padding(-5)
          }
        }
    }
    .buttonStyle(.plain)
    .accessibilityLabel(ShareCardPalette.name(background, lang: lang))
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("share-bg-\(ShareCardPalette.identifier(background))")
  }

  @ViewBuilder private func swatchFill(_ background: ShareCardBackground) -> some View {
    switch background {
    case .blur:
      if let image = content.image {
        Image(uiImage: image).resizable().scaledToFill().blur(radius: 5)
      }
    case .photo(let id):
      if let photo = ShareCardPalette.photo(id), let image = UIImage(named: photo.asset) {
        Image(uiImage: image).resizable().scaledToFill()
      }
    case .custom:
      if let custom { Image(uiImage: custom).resizable().scaledToFill() }
    case .gradient(let index):
      ShareCardPalette.gradient(index)
    case .solid(let index):
      ShareCardPalette.solid(index)
    }
  }

  // MARK: Custom photo

  /// Saves the pick downscaled, off the main thread, and selects it.
  private func importPhoto(_ item: PhotosPickerItem) async {
    do {
      guard let data = try await item.loadTransferable(type: Data.self) else { throw ShareCardMemory.Failure.unreadable }
      let memory = memory
      try await Task.detached { try memory.saveCustom(data) }.value
      custom = memory.customImage()
      customVersion += 1
      style.background = .custom
    } catch {
      importFailed = true
    }
  }

  private func removeCustom() {
    memory.removeCustom()
    custom = nil
    customVersion += 1
    if style.background == .custom { style.background = ShareCardPalette.firstPhoto }
  }

  private func slider(_ title: String, value: Binding<Double>, range: ClosedRange<Double>) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title)
        .font(.inter(11.5, .medium, relativeTo: .caption2))
        .foregroundStyle(Palette.mutedForeground)
      Slider(value: value, in: range)
        .tint(Palette.foreground)
    }
    .frame(maxWidth: .infinity)
  }

  // MARK: Render and share

  @ViewBuilder private var shareButton: some View {
    if let rendered, let renderedPreview {
      ShareLink(
        item: rendered,
        preview: SharePreview(content.headline, image: Image(uiImage: renderedPreview))
      ) {
        Text(lang == .vi ? "Chia sẻ" : "Share").fontWeight(.semibold)
      }
      .accessibilityIdentifier("share-image-link")
    } else {
      ProgressView()
    }
  }

  /// Draws the PNG a beat after the last change, so dragging a slider stays smooth.
  private func render() async {
    rendered = nil
    try? await Task.sleep(for: .milliseconds(200))
    // The renderer needs the main actor; encoding the PNG (up to 1080 by 1920) does not.
    guard !Task.isCancelled, let image = ShareCardRenderer.render(content, style: style) else { return }
    let boxed = RenderedImage(image: image)
    let encoded = await Task.detached(priority: .userInitiated) { boxed.image.pngData() }.value
    guard !Task.isCancelled, let png = encoded else { return }
    rendered = ShareCardImage(png: png)
    renderedPreview = image
    dumpForUITests(png)
  }

  /// The UI journey cannot read the app's memory. In Debug builds, when it
  /// passes a path in AIDR_SHARE_CARD_DUMP, the PNG the share sheet would get
  /// is written there so the CI artifact can show the real output.
  private func dumpForUITests(_ png: Data) {
    #if DEBUG
    guard let path = ProcessInfo.processInfo.environment["AIDR_SHARE_CARD_DUMP"] else { return }
    try? png.write(to: URL(fileURLWithPath: path), options: .atomic)
    #endif
  }
}

/// A finished bitmap handed to a detached task to encode; nothing draws into it afterwards.
private struct RenderedImage: @unchecked Sendable {
  let image: UIImage
}
