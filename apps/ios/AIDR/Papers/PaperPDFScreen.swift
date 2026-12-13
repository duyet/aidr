import AIDRKit
import Observation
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
  enum Phase {
    case loading(Double?)
    case ready(PDFDocument)
    case failed(PaperPDFLoader.Failure)
  }

  private(set) var phase: Phase = .loading(nil)
  @ObservationIgnored private let url: URL
  @ObservationIgnored private let loader: PaperPDFLoader

  init(url: URL, loader: PaperPDFLoader = .shared) {
    self.url = url
    self.loader = loader
  }

  func load() async {
    phase = .loading(nil)
    do {
      let data = try await loader.data(for: url) { [weak self] value in
        Task { @MainActor in self?.report(value) }
      }
      guard let document = PDFDocument(data: data) else {
        phase = .failed(.notPDF)
        return
      }
      phase = .ready(document)
    } catch is CancellationError {
      return
    } catch let failure as PaperPDFLoader.Failure {
      phase = .failed(failure)
    } catch {
      phase = .failed(.network)
    }
  }

  private func report(_ value: Double?) {
    if case .loading = phase { phase = .loading(value) }
  }
}

/// The paper's PDF in the app, with a way out to the browser and a share sheet.
struct PaperPDFScreen: View {
  let target: PaperPDFTarget
  let lang: Lang
  @State private var model: PaperPDFModel
  @State private var pageIndex = 0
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
    .accessibilityIdentifier("paper-pdf-screen")
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading(let fraction):
      loading(fraction)
    case .ready(let document):
      ZStack(alignment: .bottom) {
        PDFKitView(document: document, pageIndex: $pageIndex)
          .ignoresSafeArea(edges: .bottom)
          .accessibilityElement(children: .contain)
          .accessibilityIdentifier("paper-pdf-view")
        pager(count: document.pageCount)
      }
    case .failed(let failure):
      failed(failure)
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
      Button(t("Thử lại", "Try again")) { Task { await model.load() } }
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

  private func pager(count: Int) -> some View {
    let label = t("Trang \(pageIndex + 1) / \(count)", "Page \(pageIndex + 1) of \(count)")
    return Text(label)
      .font(.inter(13, .medium, relativeTo: .footnote))
      .monospacedDigit()
      .foregroundStyle(Palette.foreground)
      .padding(.horizontal, Spacing.md)
      .padding(.vertical, Spacing.xs)
      .background(Palette.background.opacity(0.92), in: Capsule())
      .overlay(Capsule().strokeBorder(Palette.border))
      .padding(.bottom, Spacing.lg)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label)
      .accessibilityIdentifier("paper-pdf-page")
  }
}

/// PDFKit's scrolling reader. `pageIndex` follows the page on screen.
struct PDFKitView: UIViewRepresentable {
  let document: PDFDocument
  @Binding var pageIndex: Int

  func makeCoordinator() -> Coordinator { Coordinator(pageIndex: $pageIndex) }

  func makeUIView(context: Context) -> PDFView {
    let view = PDFView()
    view.autoScales = true
    view.displayMode = .singlePageContinuous
    view.displayDirection = .vertical
    view.backgroundColor = .secondarySystemBackground
    view.document = document
    NotificationCenter.default.addObserver(
      context.coordinator, selector: #selector(Coordinator.pageChanged(_:)), name: .PDFViewPageChanged, object: view)
    return view
  }

  func updateUIView(_ view: PDFView, context: Context) {
    if view.document !== document { view.document = document }
  }

  @MainActor
  final class Coordinator: NSObject {
    private var pageIndex: Binding<Int>

    init(pageIndex: Binding<Int>) { self.pageIndex = pageIndex }

    @objc func pageChanged(_ note: Notification) {
      guard let view = note.object as? PDFView, let page = view.currentPage, let document = view.document else { return }
      let index = document.index(for: page)
      if pageIndex.wrappedValue != index { pageIndex.wrappedValue = index }
    }
  }
}
