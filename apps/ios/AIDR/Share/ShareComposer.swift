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
  @State private var mode = Mode.style
  /// Closed, the composer is ready to send: the card, Share and Edit. Edit opens the controls.
  @State private var editing = false
  /// The pencil strokes and text the reader added.
  @State private var annotations = ShareAnnotations()
  @State private var ink = ShareInk.red
  @State private var penWidth = 0.012
  /// The stroke being drawn, before the finger lifts.
  @State private var stroke: [CGPoint] = []
  @State private var selectedLabel: UUID?
  @State private var addingText = false
  @State private var draftText = ""
  @State private var grabChecked = false
  @State private var grabbed: UUID?
  @State private var grabOffset = CGSize.zero

  private enum Mode { case style, draw, text }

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
    let annotations: ShareAnnotations
  }

  /// The marks plus the stroke still under the finger, for the live preview.
  private var liveAnnotations: ShareAnnotations {
    var out = annotations
    if !stroke.isEmpty { out.addStroke(points: stroke, color: ink, width: penWidth) }
    return out
  }

  var body: some View {
    NavigationStack {
      GeometryReader { proxy in
        preview(in: proxy.size)
      }
      .background(Palette.muted)
      .safeAreaInset(edge: .bottom) {
        if editing { controls } else { sendRow }
      }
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
        if editing {
          ToolbarItem(placement: .confirmationAction) { shareButton }
        }
      }
    }
    .task(id: RenderKey(style: style, customVersion: customVersion, annotations: annotations)) { await render() }
    .onChange(of: style) { _, new in memory.save(new) }
    .onChange(of: mode) { _, new in
      if new != .text { selectedLabel = nil }
    }
    .onChange(of: draftText) { _, new in
      if new.count > ShareAnnotations.maxLabelLength {
        draftText = String(new.prefix(ShareAnnotations.maxLabelLength))
      }
    }
    .alert(lang == .vi ? "Thêm chữ" : "Add text", isPresented: $addingText) {
      TextField(lang == .vi ? "Nhập chữ" : "Your text", text: $draftText)
        .accessibilityIdentifier("share-text-field")
      Button(lang == .vi ? "Thêm" : "Add") { addLabel() }
      Button(lang == .vi ? "Hủy" : "Cancel", role: .cancel) { draftText = "" }
    }
    // A drag on the card draws or moves text; it must not pull the sheet down.
    .interactiveDismissDisabled(mode != .style)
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
    return ShareCardView(content: cardContent, style: style, annotations: liveAnnotations)
      .frame(width: size.width, height: size.height)
      .scaleEffect(scale)
      .frame(width: size.width * scale, height: size.height * scale)
      .overlay {
        GeometryReader { geometry in
          annotationTouch(in: geometry.size)
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .animation(.snappy, value: style.aspect)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(lang == .vi ? "Xem trước thẻ chia sẻ" : "Share card preview")
      .accessibilityIdentifier("share-preview")
  }

  // MARK: Controls

  /// The card as the reader left it last time, one tap from the share sheet.
  private var sendRow: some View {
    HStack(spacing: Spacing.md) {
      sendButton
      Button {
        withAnimation(Motion.quick) { editing = true }
      } label: {
        Label(lang == .vi ? "Chỉnh sửa" : "Edit", systemImage: "slider.horizontal.3")
          .font(.inter(15, .semibold, relativeTo: .body))
          .frame(minHeight: 36)
          .padding(.horizontal, Spacing.xs)
      }
      .aidrGlassButton()
      .accessibilityIdentifier("share-edit")
    }
    .padding(.horizontal, Spacing.lg)
    .padding(.bottom, Spacing.sm)
  }

  @ViewBuilder private var sendButton: some View {
    if let rendered, let renderedPreview {
      ShareLink(
        item: rendered,
        preview: SharePreview(content.headline, image: Image(uiImage: renderedPreview))
      ) {
        Label(lang == .vi ? "Chia sẻ" : "Share", systemImage: "square.and.arrow.up")
          .font(.inter(15, .semibold, relativeTo: .body))
          .frame(maxWidth: .infinity, minHeight: 36)
      }
      .aidrGlassButton(prominent: true)
      .accessibilityIdentifier("share-send")
    } else {
      // The PNG is drawn a beat after each change; Share waits for it.
      Button {} label: {
        ProgressView().frame(maxWidth: .infinity, minHeight: 36)
      }
      .aidrGlassButton(prominent: true)
      .disabled(true)
      .accessibilityLabel(lang == .vi ? "Chia sẻ" : "Share")
      .accessibilityIdentifier("share-send")
    }
  }

  private var controls: some View {
    VStack(spacing: Spacing.md) {
      Button {
        mode = .style
        withAnimation(Motion.quick) { editing = false }
      } label: {
        Text(lang == .vi ? "Xong" : "Done")
          .font(.inter(15, .semibold, relativeTo: .body))
          .frame(maxWidth: .infinity, minHeight: 36)
      }
      .aidrGlassButton()
      .accessibilityIdentifier("share-edit-done")
      modeRow
      switch mode {
      case .style: styleControls
      case .draw: drawControls
      case .text: textControls
      }
    }
    .padding(Spacing.lg)
    .aidrGlass(.regular, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
    .padding(.horizontal, Spacing.md)
    .padding(.bottom, Spacing.xs)
  }

  /// The backgrounds and sliders, as they always were.
  private var styleControls: some View {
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
  }

  // MARK: Draw and text

  private var modeRow: some View {
    HStack(spacing: Spacing.sm) {
      modeButton(.style, title: lang == .vi ? "Kiểu" : "Style", icon: "paintpalette", id: "share-mode-style")
      modeButton(.draw, title: lang == .vi ? "Vẽ" : "Draw", icon: "pencil.tip", id: "share-mode-draw")
      modeButton(.text, title: lang == .vi ? "Chữ" : "Text", icon: "textformat", id: "share-mode-text")
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("share-mode")
  }

  private func modeButton(_ target: Mode, title: String, icon: String, id: String) -> some View {
    let selected = mode == target
    return Button {
      mode = target
    } label: {
      Label(title, systemImage: icon)
        .font(.inter(13, .semibold, relativeTo: .footnote))
        .foregroundStyle(Palette.foreground)
        .frame(maxWidth: .infinity, minHeight: 36)
        .background(selected ? Palette.muted : Color.clear, in: Capsule())
        .overlay(Capsule().strokeBorder(selected ? Palette.foreground : Palette.border, lineWidth: selected ? 1.5 : 1))
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier(id)
  }

  private var inkRow: some View {
    HStack(spacing: 6) {
      ForEach(ShareInk.allCases) { color in
        Button {
          pickInk(color)
        } label: {
          Circle()
            .fill(Color(hex: color.hex))
            .frame(width: 26, height: 26)
            .overlay(Circle().strokeBorder(Palette.border, lineWidth: 1))
            .overlay {
              if ink == color {
                Circle().strokeBorder(Palette.foreground, lineWidth: 2.5).padding(-4)
              }
            }
            .frame(minWidth: 34, minHeight: 40)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(color.name(lang))
        .accessibilityAddTraits(ink == color ? .isSelected : [])
        .accessibilityIdentifier("share-ink-\(color.rawValue)")
      }
    }
    .frame(maxWidth: .infinity)
  }

  private var drawControls: some View {
    VStack(spacing: Spacing.sm) {
      inkRow
      HStack(spacing: Spacing.lg) {
        slider(lang == .vi ? "Nét" : "Width", value: $penWidth, range: ShareStroke.widthRange)
          .accessibilityIdentifier("share-draw-width")
        Button {
          annotations.undo()
        } label: {
          Image(systemName: "arrow.uturn.backward").frame(minWidth: 44, minHeight: 44)
        }
        .disabled(annotations.isEmpty)
        .accessibilityLabel(lang == .vi ? "Hoàn tác" : "Undo")
        .accessibilityIdentifier("share-draw-undo")
        Button {
          annotations.clear()
          selectedLabel = nil
        } label: {
          Image(systemName: "trash").frame(minWidth: 44, minHeight: 44)
        }
        .disabled(annotations.isEmpty)
        .accessibilityLabel(lang == .vi ? "Xóa hết" : "Clear")
        .accessibilityIdentifier("share-draw-clear")
      }
      .foregroundStyle(Palette.foreground)
    }
  }

  private var textControls: some View {
    VStack(spacing: Spacing.sm) {
      inkRow
      HStack(spacing: Spacing.lg) {
        slider(lang == .vi ? "Cỡ chữ" : "Size", value: labelScale, range: ShareLabel.scaleRange)
          .disabled(selectedLabel == nil)
          .accessibilityIdentifier("share-text-size")
        Button {
          draftText = ""
          addingText = true
        } label: {
          Label(lang == .vi ? "Thêm chữ" : "Add text", systemImage: "plus")
            .font(.inter(13, .semibold, relativeTo: .footnote))
            .frame(minHeight: 44)
        }
        .accessibilityIdentifier("share-text-add")
        Button(role: .destructive) {
          if let id = selectedLabel { annotations.removeLabel(id) }
          selectedLabel = nil
        } label: {
          Image(systemName: "trash").frame(minWidth: 44, minHeight: 44)
        }
        .disabled(selectedLabel == nil)
        .accessibilityLabel(lang == .vi ? "Xóa chữ" : "Delete text")
        .accessibilityIdentifier("share-text-delete")
      }
      .foregroundStyle(Palette.foreground)
    }
  }

  /// A color tapped in Text mode recolors the selected text; it is also the ink for the next stroke or text.
  private func pickInk(_ color: ShareInk) {
    ink = color
    if mode == .text, let id = selectedLabel { annotations.setLabelColor(color, for: id) }
  }

  private var labelScale: Binding<Double> {
    Binding(
      get: { selectedLabel.flatMap { annotations.label($0)?.scale } ?? 1 },
      set: { value in
        if let id = selectedLabel { annotations.setLabelScale(value, for: id) }
      })
  }

  private func addLabel() {
    selectedLabel = annotations.addLabel(text: draftText, color: ink)
    draftText = ""
  }

  /// A touch in the preview as a point on the card, 0...1.
  private func unit(_ point: CGPoint, in size: CGSize) -> CGPoint {
    ShareAnnotations.clamp(CGPoint(x: point.x / max(size.width, 1), y: point.y / max(size.height, 1)))
  }

  private func drawGesture(in size: CGSize) -> some Gesture {
    DragGesture(minimumDistance: 0)
      .onChanged { value in
        stroke.append(unit(value.location, in: size))
      }
      .onEnded { value in
        stroke.append(unit(value.location, in: size))
        annotations.addStroke(points: stroke, color: ink, width: penWidth)
        stroke = []
      }
  }

  /// One gesture for tap and drag: the touch grabs the text under it, if any, and moves it.
  private func labelGesture(in size: CGSize) -> some Gesture {
    DragGesture(minimumDistance: 0)
      .onChanged { value in
        if !grabChecked {
          grabChecked = true
          let start = unit(value.startLocation, in: size)
          let hit = annotations.label(at: start, cardSize: size)
          selectedLabel = hit?.id
          grabbed = hit?.id
          if let hit {
            grabOffset = CGSize(width: hit.center.x - start.x, height: hit.center.y - start.y)
          }
        }
        guard let id = grabbed else { return }
        let now = unit(value.location, in: size)
        annotations.moveLabel(id, to: CGPoint(x: now.x + grabOffset.width, y: now.y + grabOffset.height))
      }
      .onEnded { _ in
        grabChecked = false
        grabbed = nil
      }
  }

  /// The gesture layer over the preview; the card itself is not touched.
  @ViewBuilder private func annotationTouch(in size: CGSize) -> some View {
    switch mode {
    case .style:
      EmptyView()
    case .draw:
      Color.clear.contentShape(Rectangle()).gesture(drawGesture(in: size))
    case .text:
      ZStack {
        if let id = selectedLabel, let label = annotations.label(id) {
          let box = label.boxSize(cardWidth: size.width)
          RoundedRectangle(cornerRadius: 6, style: .continuous)
            .strokeBorder(Palette.foreground, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
            .frame(width: box.width + 12, height: box.height + 8)
            .position(x: label.center.x * size.width, y: label.center.y * size.height)
            .allowsHitTesting(false)
        }
        Color.clear.contentShape(Rectangle()).gesture(labelGesture(in: size))
      }
    }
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
    guard !Task.isCancelled, let image = ShareCardRenderer.render(cardContent, style: style, annotations: annotations) else { return }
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
