import {
  EN_SUMMARY_MAX_CHARS,
  EN_SUMMARY_TARGET_CHARS,
  SUMMARY_MAX_SENTENCES,
  VI_SUMMARY_MAX_CHARS,
  VI_SUMMARY_TARGET_CHARS,
} from "../../worker/summary-budget.js";
import type { Lang } from "./types.js";

export const SUMMARY_LENGTHS = ["very_short", "short", "medium"] as const;
export type SummaryLength = (typeof SUMMARY_LENGTHS)[number];
export type GeneratedLength = Exclude<SummaryLength, "short">;

export const DEFAULT_SUMMARY_LENGTH: SummaryLength = "short";

export interface SummaryLimit {
  target: readonly [number, number];
  max: number;
  maxSentences: number;
}

export const SUMMARY_LIMITS: Record<
  Lang,
  Record<SummaryLength, SummaryLimit>
> = {
  en: {
    very_short: { target: [60, 90], max: 100, maxSentences: 1 },
    short: {
      target: EN_SUMMARY_TARGET_CHARS,
      max: EN_SUMMARY_MAX_CHARS,
      maxSentences: SUMMARY_MAX_SENTENCES,
    },
    medium: { target: [280, 380], max: 420, maxSentences: 4 },
  },
  vi: {
    very_short: { target: [70, 105], max: 120, maxSentences: 1 },
    short: {
      target: VI_SUMMARY_TARGET_CHARS,
      max: VI_SUMMARY_MAX_CHARS,
      maxSentences: SUMMARY_MAX_SENTENCES,
    },
    medium: { target: [320, 440], max: 480, maxSentences: 4 },
  },
};

/** One language's versions of one story. Never holds the other language. */
export interface SummaryVersions {
  very_short: string | null;
  short: string | null;
  medium: string | null;
}

export function parseSummaryLength(value: unknown): SummaryLength {
  return SUMMARY_LENGTHS.find((length) => length === value) ?? "short";
}

function present(text: string | null | undefined): string | null {
  const trimmed = text?.trim();
  return trimmed ? trimmed : null;
}

/** The text to show and the length it really is. Falls back to short in the
 * same language. Null when short is missing too. */
export function pickSummary(
  versions: SummaryVersions,
  wanted: SummaryLength
): { text: string; length: SummaryLength } | null {
  const asked = present(versions[wanted]);
  if (asked) return { text: asked, length: wanted };
  const fallback = present(versions.short);
  return fallback ? { text: fallback, length: "short" } : null;
}
