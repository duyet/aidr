import type { SummaryLength } from "./summary-length";
import type { Lang } from "./types";

export const REPORT_REASONS = {
  summary: ["wrong_fact", "wrong_number", "unclear", "too_long", "too_short"],
  translation: ["bad_translation", "wrong_fact", "english_left"],
  picture: ["wrong_picture", "broken", "offensive"],
  link: ["broken", "paywall", "wrong_page"],
  feedback: ["bug", "idea", "other"],
} as const;

export type ReportTarget = keyof typeof REPORT_REASONS;
export type ReportReason = (typeof REPORT_REASONS)[ReportTarget][number];

export interface ReportDraft {
  target: ReportTarget;
  reason: ReportReason;
  itemId?: string;
  lang?: Lang;
  length?: SummaryLength;
  promptVersion?: number;
}

export function reportBody(draft: ReportDraft): Record<string, unknown> {
  const body: Record<string, unknown> = {
    v: 2,
    target: draft.target,
    reason: draft.reason,
  };
  if (draft.target === "feedback") {
    if (draft.itemId) body.item_id = draft.itemId;
    return body;
  }
  body.item_id = draft.itemId;
  if (draft.target === "summary" || draft.target === "translation") {
    body.lang = draft.lang;
    if (draft.length) body.length = draft.length;
    if (draft.promptVersion !== undefined) {
      body.prompt_version = draft.promptVersion;
    }
  } else if (draft.lang) {
    body.lang = draft.lang;
  }
  return body;
}

export type ReportOutcome = "sent" | "limited" | "failed";

export async function sendReport(draft: ReportDraft): Promise<ReportOutcome> {
  try {
    const res = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(reportBody(draft)),
    });
    if (res.status === 204) return "sent";
    return res.status === 429 ? "limited" : "failed";
  } catch {
    return "failed";
  }
}
