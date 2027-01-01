import type { Lang } from "../lib/types";

/** Exact phrase for the accessible name, and the short text a tight row shows. */
export interface ViewCountText {
  /** Full phrase. Always the accessible name. */
  label: string;
  /** What a loose line shows: the phrase, or the short form from 10,000. */
  shown: string;
  /** Eye-row text: the grouped number, or the short form from 10,000. */
  short: string;
}

/**
 * One combined open count. Nothing for a missing, bad, or zero count.
 * Under 10,000 the phrase is the grouped number. From 10,000 the short
 * text is one decimal thousand (12.3K / 12,3 N), dropping a trailing .0.
 */
export function formatViewCount(
  n: number | null | undefined,
  lang: Lang
): ViewCountText | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1) return null;
  const count = Math.floor(n);
  if (count < 1) return null;

  const grouped =
    lang === "vi"
      ? count.toLocaleString("vi-VN")
      : count.toLocaleString("en-US");
  const label =
    lang === "vi"
      ? `${grouped} lượt xem`
      : count === 1
        ? "1 view"
        : `${grouped} views`;

  if (count < 10_000) return { label, shown: label, short: grouped };

  const scaled = Math.round(count / 100) / 10;
  const digits = Number.isInteger(scaled) ? String(scaled) : scaled.toFixed(1);
  const short = lang === "vi" ? `${digits.replace(".", ",")} N` : `${digits}K`;
  return { label, shown: short, short };
}
