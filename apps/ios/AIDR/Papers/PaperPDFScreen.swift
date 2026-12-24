import AIDRKit
import Observation
import os
import PDFKit
import SwiftUI

/// What the reader opens: the PDF, and the title shown over it.
struct PaperPDFTarget: Identifiable {
  let pdfURL: URL
  let title: String
  var id: URL { pdfURL }
}

@MainActor
@Observable
final class PaperPDFModel {
  /// The page on screen. `pdfPage` is that page's index inside `document`:
  /// an excerpt is a one-page file, so the two are not the same number.
  struct Picture {
    var document: PDFDocument
    var pdfPage: Int
    var anchor: Int
    var complete: Bool
  }

  private(set) var fraction: Double?
  private(set) var failure: PaperPDFLoader.Failure?
  private(set) var count = 0
  private(set) var picture: Picture?
  @ObservationIgnored private let url: URL
  @ObservationIgnored private let loader: PaperPDFLoader
  @ObservationIgnored private let focusBox = OSAllocatedUnfairLock(initialState: 0)
  @ObservationIgnored private var page = 0
  @ObservationIgnored private var ticket = 0
  @ObservationIgnored private var full: PDFDocument?
  @ObservationIgnored private var excerpts: [Int: PDFDocument] = [:]

  init(url: URL, loader: PaperPDFLoader = .shared) {
    self.url = url
    self.loader = loader
  }

  func show(_ page: Int) {
    let page = max(0, page)
    focusBox.withLock { $0 = page }
    self.page = page
    publish()
  }

  func load() async {
    ticket += 1
    let ticket = ticket
    failure = nil
    fraction = nil
    full = nil
    excerpts = [:]
    count = 0
    picture = nil
    let focusBox = focusBox
    do {
      let pages = await loader.read(url, focus: { focusBox.withLock { $0 } })
      for try await event in pages {
        if ticket != self.ticket { return }
        switch event {
        case .progress(let value):
          // A tick must not rebuild the page that is already on screen.
          if picture == nil { fraction = value }
        case .opened(let doc):
          apply(doc)
        }
      }
    } catch is CancellationError {
      return
    } catch let failure as PaperPDFLoader.Failure {
      if ticket != self.ticket { return }
      self.failure = failure
      picture = nil
    } catch {
      if ticket != self.ticket { return }
      failure = .network
      picture = nil
    }
  }

  private func apply(_ doc: PaperPDFPageDocument) {
    if full != nil, !doc.complete { return }
    if doc.complete {
      guard let pdf = PDFDocument(data: doc.pdf), pdf.pageCount > 0 else {
        failure = .notPDF
        picture = nil
        return
      }
      full = pdf
      count = pdf.pageCount
      publish()
      return
    }
    // A rebuilt file PDFKit cannot open is not a page. The whole download may still be.
    guard doc.pages.count == 1, let paperPage = doc.pages.first, let pdf = PDFDocument(data: doc.pdf), pdf.pageCount > 0
    else { return }
    excerpts[paperPage] = pdf
    count = max(count, doc.pageCount, paperPage + 1)
    publish()
  }

  private func publish() {
    let next = currentPicture()
    if picture == nil, next == nil { return }
    if let picture, let next, picture.document === next.document, picture.pdfPage == next.pdfPage,
      picture.anchor == next.anchor, picture.complete == next.complete
    {
      return
    }
    picture = next
  }

  private func currentPicture() -> Picture? {
    if let full {
      guard page >= 0, page < full.pageCount else { return nil }
      return Picture(document: full, pdfPage: page, anchor: 0, complete: true)
    }
    guard let excerpt = excerpts[page] else { return nil }
    return Picture(document: excerpt, pdfPage: 0, anchor: page, complete: false)
  }
}

/// The paper's PDF in the app, with a way out to the browser and a share sheet.
struct PaperPDFScreen: View {
  let target: PaperPDFTarget
  let lang: Lang
  @State private var model: PaperPDFModel
  @State private var pageIndex = 0
  @AppStorage(SettingsKey.paperPDFScrolls) private var scrolls = false
  @Environment(\.dismiss) private var dismiss
  @Environment(\.openURL) private var openURL

  init(target: PaperPDFTarget, lang: Lang) {
    self.target = target
    self.lang = lang
    _model = State(initialValue: PaperPDFModel(url: target.pdfURL))
  }

  private func t(_ vi: String, _ en: String) -> String { lang.pick(vi, en) }

  var body: some View {
    NavigationStack {
      content
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.background)
        .navigationTitle(target.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .topBarLeading) {
            Button(t("Xong", "Done")) { dismiss() }
              .accessibilityIdentifier("paper-pdf-done")
          }
          ToolbarItemGroup(placement: .topBarTrailing) {
            Button {
              openURL(target.pdfURL)
            } label: {
              Image(systemName: "safari")
            }
            .accessibilityLabel(t("Mở trong trình duyệt", "Open in browser"))
            .accessibilityIdentifier("paper-pdf-browser")
            ShareLink(item: target.pdfURL)
              .accessibilityLabel(t("Chia sẻ paper", "Share the paper"))
              .accessibilityIdentifier("paper-pdf-share")
          }
        }
    }
    .task { await model.load() }
    .onChange(of: pageIndex) { _, new in model.show(new) }
    .accessibilityIdentifier("paper-pdf-screen")
  }

  @ViewBuilder private var content: some View {
    if let failure = model.failure {
      failed(failure)
    } else if let picture = model.picture {
      ZStack(alignment: .bottom) {
        PDFKitView(picture: picture, scrolls: scrolls, pageIndex: $pageIndex)
          .ignoresSafeArea(edges: .bottom)
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("paper-pdf-view")
        if model.count > 0 { controls(count: model.count) }
      }
    } else {
      VStack(spacing: Spacing.md) {
        loading(model.fraction)
        if model.count > 0 { controls(count: model.count) }
      }
    }
  }

  private func loading(_ fraction: Double?) -> some View {
    let status: String
    if let fraction {
      let percent = Int(fraction * 100)
      status = t("Đang tải PDF \(percent)%", "Loading the PDF \(percent)%")
    } else {
      status = t("Đang tải PDF", "Loading the PDF")
    }
    return VStack(spacing: Spacing.md) {
      if let fraction {
        ProgressView(value: fraction).frame(maxWidth: 220)
      } else {
        ProgressView()
      }
      Text(status)
        .font(.inter(15, relativeTo: .body))
        .foregroundStyle(Palette.mutedForeground)
    }
    .padding(Spacing.lg)
    .accessibilityElement(children: .combine)
    .accessibilityIdentifier("paper-pdf-loading")
  }

  private func failed(_ failure: PaperPDFLoader.Failure) -> some View {
    ContentUnavailableView {
      Label(t("Không mở được PDF", "Could not open the PDF"), systemImage: "doc.badge.ellipsis")
        .accessibilityIdentifier("paper-pdf-error")
    } description: {
      Text(message(failure))
    } actions: {
      Button(t("Thử lại", "Try again")) {
        pageIndex = 0
        Task { await model.load() }
      }
      .buttonStyle(.borderedProminent)
      .accessibilityIdentifier("paper-pdf-retry")
      Button(t("Mở trong trình duyệt", "Open in browser")) { openURL(target.pdfURL) }
        .accessibilityIdentifier("paper-pdf-failed-browser")
    }
    // No identifier on the container: SwiftUI stamps it over every child, which hid the retry button from UI tests.
  }

  private func message(_ failure: PaperPDFLoader.Failure) -> String {
    switch failure {
    case .network:
      t("Không kết nối được tới arXiv. Kiểm tra mạng rồi thử lại.", "Could not reach arXiv. Check your connection and try again.")
    case .server(let status):
      t("arXiv trả về lỗi \(status).", "arXiv answered with error \(status).")
    case .notPDF:
      t("arXiv không trả về một tệp PDF.", "arXiv did not send a PDF.")
    case .tooLarge:
      t("Tệp PDF quá lớn để mở trong ứng dụng.", "The PDF is too large to open in the app.")
    }
  }

  /// Two separate controls: page navigation and the display mode.
  private func controls(count: Int) -> some View {
    HStack(spacing: Spacing.sm) {
      pager(count: count)
      displayMode
    }
    .padding(.bottom, Spacing.lg)
  }

  private func pill<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    content()
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .background(Palette.background.opacity(0.92), in: Capsule())
      .overlay(Capsule().strokeBorder(Palette.border))
  }

  private func pager(count: Int) -> some View {
    let position = "\(pageIndex + 1) / \(count)"
    let label = t("Trang \(pageIndex + 1) / \(count)", "Page \(pageIndex + 1) of \(count)")
    return pill {
      HStack(spacing: Spacing.sm) {
        Button {
          pageIndex = max(0, pageIndex - 1)
        } label: {
          Image(systemName: "chevron.left")
        }
        .disabled(pageIndex <= 0)
        .accessibilityLabel(t("Trang trước", "Previous page"))
        Text(position)
          .font(.inter(13, .medium, relativeTo: .footnote))
          .monospacedDigit()
          .foregroundStyle(Palette.foreground)
          .accessibilityLabel(label)
          .accessibilityIdentifier("paper-pdf-page")
        Button {
          pageIndex = min(count - 1, pageIndex + 1)
        } label: {
          Image(systemName: "chevron.right")
        }
        .disabled(pageIndex + 1 >= count)
        .accessibilityLabel(t("Trang sau", "Next page"))
      }
    }
  }

  private var displayMode: some View {
    let mode = scrolls ? t("Cuộn", "Scroll") : t("Từng trang", "Pages")
    return Menu {
      Picker(t("Cách xem", "View as"), selection: $scrolls) {
        Label(t("Từng trang", "Page by page"), systemImage: "arrow.left.arrow.right").tag(false)
        Label(t("Cuộn dọc", "Scroll"), systemImage: "arrow.up.arrow.down").tag(true)
      }
    } label: {
      pill {
        HStack(spacing: Spacing.xs) {
          Image(systemName: scrolls ? "arrow.up.arrow.down" : "arrow.left.arrow.right")
          Text(mode)
            .font(.inter(13, .medium, relativeTo: .footnote))
        }
        .foregroundStyle(Palette.foreground)
      }
    }
    .accessibilityLabel(t("Cách xem", "View as"))
    .accessibilityValue(scrolls ? t("Cuộn dọc", "Scroll") : t("Từng trang", "Page by page"))
    .accessibilityIdentifier("paper-pdf-layout")
  }
}

/// One page at a time, or one long scroll when the reader picks it. A finished file
/// can be swiped or scrolled; an excerpt stays on the paper page it was built for.
struct PDFKitView: UIViewRepresentable {
  let picture: PaperPDFModel.Picture
  let scrolls: Bool
  @Binding var pageIndex: Int

  func makeCoordinator() -> Coordinator { Coordinator(pageIndex: $pageIndex) }

  func makeUIView(context: Context) -> PDFView {
    let view = PDFView()
    view.autoScales = true
    view.backgroundColor = .secondarySystemBackground
    NotificationCenter.default.addObserver(
      context.coordinator, selector: #selector(Coordinator.pageChanged(_:)), name: .PDFViewPageChanged, object: view)
    return view
  }

  func updateUIView(_ view: PDFView, context: Context) {
    let coordinator = context.coordinator
    let long = scrolls && picture.complete
    let paged = picture.complete && !scrolls
    coordinator.anchor = picture.anchor
    coordinator.complete = picture.complete
    coordinator.applying = true
    defer { coordinator.applying = false }
    if coordinator.long != long {
      coordinator.long = long
      coordinator.synced = nil
    }
    if view.isUsingPageViewController, !paged { view.usePageViewController(false, withViewOptions: nil) }
    let direction: PDFDisplayDirection = long ? .vertical : .horizontal
    let mode: PDFDisplayMode = long ? .singlePageContinuous : .singlePage
    if view.displayDirection != direction { view.displayDirection = direction }
    if view.displayMode != mode { view.displayMode = mode }
    if !view.isUsingPageViewController, paged { view.usePageViewController(true, withViewOptions: nil) }
    if view.document !== picture.document {
      view.document = picture.document
      coordinator.synced = nil
    }
    // While the reader scrolls, the picture can be a page behind. Going to it would pull the text back.
    if long, picture.pdfPage != pageIndex || coordinator.synced == picture.pdfPage { return }
    if let page = picture.document.page(at: picture.pdfPage), long || view.currentPage !== page {
      UIView.performWithoutAnimation { view.go(to: page) }
    }
    coordinator.synced = picture.pdfPage
  }

  @MainActor
  final class Coordinator: NSObject {
    private var pageIndex: Binding<Int>
    var anchor = 0
    var complete = false
    var applying = false
    var long: Bool?
    /// The page both the view and the pager agree on, so a scroll does not jump to a page top.
    var synced: Int?

    init(pageIndex: Binding<Int>) { self.pageIndex = pageIndex }

    @objc func pageChanged(_ note: Notification) {
      if applying { return }
      guard let view = note.object as? PDFView, let page = view.currentPage, let document = view.document else { return }
      let paper = complete ? document.index(for: page) : anchor
      synced = paper
      if pageIndex.wrappedValue != paper { pageIndex.wrappedValue = paper }
    }
  }
}
