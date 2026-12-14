import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { type ReactElement, useState } from "react";
import {
  REPORT_REASONS,
  type ReportOutcome,
  type ReportReason,
  type ReportTarget,
  sendReport,
} from "../../lib/report";
import type { SummaryLength } from "../../lib/summary-length";
import type { Lang } from "../../lib/types";

type Text = Record<Lang, string>;

const TARGET_LABEL: Record<ReportTarget, Text> = {
  summary: { en: "The summary is wrong", vi: "Tóm tắt sai" },
  translation: {
    en: "The translation reads badly",
    vi: "Bản dịch đọc không ổn",
  },
  picture: { en: "Wrong picture", vi: "Ảnh không đúng" },
  link: { en: "The link is broken", vi: "Đường dẫn hỏng" },
  feedback: { en: "Something else", vi: "Vấn đề khác" },
};

const REASON_LABEL: Record<ReportReason, Text> = {
  wrong_fact: { en: "A fact is wrong", vi: "Sai thông tin" },
  wrong_number: { en: "A number is wrong", vi: "Sai số liệu" },
  unclear: { en: "Hard to follow", vi: "Khó hiểu" },
  too_long: { en: "Too long", vi: "Quá dài" },
  too_short: { en: "Too short", vi: "Quá ngắn" },
  bad_translation: { en: "Reads badly", vi: "Đọc không tự nhiên" },
  english_left: { en: "English left in", vi: "Còn sót tiếng Anh" },
  wrong_picture: { en: "Wrong picture", vi: "Ảnh không đúng" },
  broken: { en: "Broken", vi: "Bị hỏng" },
  offensive: { en: "Offensive", vi: "Không phù hợp" },
  paywall: { en: "Behind a paywall", vi: "Bị chặn trả phí" },
  wrong_page: { en: "Wrong page", vi: "Sai trang" },
  bug: { en: "Something is broken", vi: "Có lỗi" },
  idea: { en: "An idea", vi: "Ý tưởng" },
  other: { en: "Something else", vi: "Khác" },
};

const COPY = {
  en: {
    title: "Report a problem",
    feedbackTitle: "Send feedback",
    close: "Close",
    what: "What is wrong?",
    why: "Which part?",
    send: "Send",
    sending: "Sending",
    thanks: "Thanks. We'll look at it.",
    limited: "You have sent a lot today. Try again tomorrow.",
    failed: "Could not send. Try again.",
  },
  vi: {
    title: "Báo lỗi",
    feedbackTitle: "Gửi góp ý",
    close: "Đóng",
    what: "Có vấn đề gì?",
    why: "Cụ thể là gì?",
    send: "Gửi",
    sending: "Đang gửi",
    thanks: "Cảm ơn bạn. Chúng tôi sẽ xem lại.",
    limited: "Hôm nay bạn đã gửi khá nhiều. Mai thử lại nhé.",
    failed: "Chưa gửi được. Thử lại nhé.",
  },
} as const;

export interface ReportStory {
  id: string;
  hasPicture: boolean;
  length?: SummaryLength;
  promptVersion?: number;
}

export function targetsFor(
  story: ReportStory | undefined,
  lang: Lang
): ReportTarget[] {
  if (!story) return ["feedback"];
  const targets: ReportTarget[] = ["summary"];
  if (lang === "vi") targets.push("translation");
  if (story.hasPicture) targets.push("picture");
  targets.push("link");
  return targets;
}

const FIELD = "flex min-h-9 cursor-pointer items-center gap-2 text-[14px]";

export function ReportSheet({
  lang,
  story,
  initialTarget,
  onClose,
}: {
  lang: Lang;
  story?: ReportStory;
  initialTarget?: ReportTarget;
  onClose: () => void;
}): ReactElement {
  const copy = COPY[lang];
  const targets = targetsFor(story, lang);
  const [open, setOpen] = useState(true);
  const [target, setTarget] = useState<ReportTarget>(
    initialTarget && targets.includes(initialTarget)
      ? initialTarget
      : targets[0]
  );
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [outcome, setOutcome] = useState<ReportOutcome | "sending" | null>(
    null
  );

  const submit = async () => {
    if (!reason) return;
    setOutcome("sending");
    const withVersion = target === "summary" || target === "translation";
    setOutcome(
      await sendReport({
        target,
        reason,
        itemId: story?.id,
        lang,
        ...(withVersion && story?.length ? { length: story.length } : {}),
        ...(withVersion && story?.promptVersion !== undefined
          ? { promptVersion: story.promptVersion }
          : {}),
      })
    );
  };

  const message =
    outcome === "sent"
      ? copy.thanks
      : outcome === "limited"
        ? copy.limited
        : outcome === "failed"
          ? copy.failed
          : null;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <DialogBackdrop className="fixed inset-0 bg-black/60" />
      <DialogContent className="fixed bottom-[calc(12px+env(safe-area-inset-bottom))] left-1/2 max-h-[calc(100dvh-24px)] w-[min(480px,calc(100%-24px))] -translate-x-1/2 overflow-y-auto rounded-2xl bg-card p-4 text-card-foreground shadow-xl min-[700px]:top-1/2 min-[700px]:bottom-auto min-[700px]:-translate-y-1/2">
        <div className="flex items-center justify-between gap-3">
          <DialogTitle className="text-[17px] font-semibold">
            {story ? copy.title : copy.feedbackTitle}
          </DialogTitle>
          <DialogClose
            aria-label={`Esc: ${copy.close}`}
            className="btn-soft font-mono text-[11px] uppercase"
          >
            Esc
          </DialogClose>
        </div>
        {outcome === "sent" ? (
          <p role="status" className="mt-4 text-[14px]">
            {message}
          </p>
        ) : (
          <form
            className="mt-3 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {targets.length > 1 && (
              <fieldset className="grid gap-0.5">
                <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                  {copy.what}
                </legend>
                {targets.map((t) => (
                  <label key={t} className={FIELD}>
                    <input
                      type="radio"
                      name="report-target"
                      checked={target === t}
                      onChange={() => {
                        setTarget(t);
                        setReason(null);
                      }}
                    />
                    {TARGET_LABEL[t][lang]}
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className="grid gap-0.5">
              <legend className="mb-1 text-[12px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">
                {copy.why}
              </legend>
              {REPORT_REASONS[target].map((r) => (
                <label key={r} className={FIELD}>
                  <input
                    type="radio"
                    name="report-reason"
                    checked={reason === r}
                    onChange={() => setReason(r)}
                  />
                  {REASON_LABEL[r][lang]}
                </label>
              ))}
            </fieldset>
            {message && (
              <p role="alert" className="text-[13px] text-muted-foreground">
                {message}
              </p>
            )}
            <button
              type="submit"
              disabled={!reason || outcome === "sending"}
              className="btn-soft justify-self-start disabled:opacity-50"
            >
              {outcome === "sending" ? copy.sending : copy.send}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
