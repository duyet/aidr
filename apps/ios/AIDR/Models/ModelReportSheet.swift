import AIDRKit
import SwiftUI

/// "This model has no logo", "wrong picture", "wrong number", or a short other note.
/// Sent as feedback. A model id is not a story id, so the note names the model instead.
struct ModelReportSheet: View {
  let release: ModelRelease
  let lang: Lang

  @Environment(\.dismiss) private var dismiss
  @State private var phase: Phase = .choosing

  private enum Reason: String, CaseIterable {
    case logo, picture, number, other

    func title(_ lang: Lang) -> String {
      switch self {
      case .logo: lang.pick("Thiếu logo", "Missing logo")
      case .picture: lang.pick("Sai ảnh", "Wrong picture")
      case .number: lang.pick("Sai số", "Wrong number")
      case .other: lang.pick("Khác", "Other")
      }
    }

    var note: String {
      switch self {
      case .logo: "Missing logo"
      case .picture: "Wrong picture"
      case .number: "Wrong number"
      case .other: "Other"
      }
    }
  }

  private enum Phase: Equatable {
    case choosing, sending, sent, failed
  }

  var body: some View {
    NavigationStack {
      VStack(alignment: .leading, spacing: Spacing.md) {
        Text(release.family)
          .font(.inter(15, .semibold, relativeTo: .subheadline))
          .foregroundStyle(Palette.foreground)
        switch phase {
        case .sent:
          Text(lang.pick("Đã gửi. Cảm ơn.", "Sent. Thank you."))
            .font(.inter(15, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityIdentifier("model-report-sent")
        case .failed:
          Text(lang.pick("Chưa gửi được. Thử lại.", "Couldn't send it. Try again."))
            .font(.inter(15, relativeTo: .subheadline))
            .foregroundStyle(Palette.mutedForeground)
            .accessibilityIdentifier("model-report-failed")
          reasons
        case .choosing, .sending:
          reasons
        }
        Spacer(minLength: 0)
      }
      .padding(Spacing.lg)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .background(Palette.background)
      .navigationTitle(lang.pick("Báo lỗi", "Report"))
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(lang.pick("Đóng", "Close")) { dismiss() }
            .accessibilityIdentifier("model-report-close")
        }
      }
    }
    .presentationDetents([.medium])
    .accessibilityIdentifier("model-report")
  }

  private var reasons: some View {
    VStack(spacing: Spacing.sm) {
      ForEach(Reason.allCases, id: \.self) { reason in
        Button { Task { await send(reason) } } label: {
          Text(reason.title(lang))
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(QuietButtonStyle())
        .disabled(phase == .sending)
        .accessibilityIdentifier("model-report-\(reason.rawValue)")
      }
    }
  }

  private func send(_ reason: Reason) async {
    guard phase != .sending else { return }
    phase = .sending
    let note = ModelFeedback.note(family: release.family, org: release.org, reason: reason.note)
    let ok = await ModelFeedback.live.send(note: note)
    phase = ok ? .sent : .failed
  }
}
