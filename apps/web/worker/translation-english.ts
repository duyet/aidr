import type { HealthIssue } from "./health.js";
import { looksVietnamese } from "./tldr-lang.js";

interface ModelViEnglish {
  translated: number;
  english: number;
}

export type ViEnglishTally = Record<string, ModelViEnglish>;

export interface ViEnglishRow {
  model: string | null;
  summary: string;
}

export const VI_ENGLISH_MIN_ROWS = 40;
export const VI_ENGLISH_ALERT_RATE = 0.1;
export const VI_ENGLISH_WINDOW_MS = 24 * 3600 * 1000;

export const VI_ENGLISH_KEY_PREFIX = "translation-english:";

export function viEnglishKey(model: string): string {
  return `${VI_ENGLISH_KEY_PREFIX}${model}`;
}

function isEnglish(text: string): boolean {
  return text.trim() !== "" && !looksVietnamese(text);
}

function add(into: ViEnglishTally, model: string, counts: ModelViEnglish) {
  const m = into[model] ?? { translated: 0, english: 0 };
  into[model] = {
    translated: m.translated + counts.translated,
    english: m.english + counts.english,
  };
}

export function tallyViEnglish(rows: Iterable<ViEnglishRow>): ViEnglishTally {
  const tally: ViEnglishTally = {};
  for (const row of rows) {
    if (!row.model) continue;
    add(tally, row.model, {
      translated: 1,
      english: isEnglish(row.summary) ? 1 : 0,
    });
  }
  return tally;
}

export function mergeViEnglish(
  ...tallies: readonly ViEnglishTally[]
): ViEnglishTally {
  const out: ViEnglishTally = {};
  for (const tally of tallies) {
    for (const [model, counts] of Object.entries(tally))
      add(out, model, counts);
  }
  return out;
}

const count = (v: unknown): number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;

export function parseViEnglish(json: unknown): ViEnglishTally {
  if (typeof json !== "string") return {};
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return {};
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const tally: ViEnglishTally = {};
  for (const [model, counts] of Object.entries(value)) {
    if (!counts || typeof counts !== "object") continue;
    const { translated, english } = counts as Record<string, unknown>;
    const t = count(translated);
    if (t === 0) continue;
    tally[model] = { translated: t, english: Math.min(count(english), t) };
  }
  return tally;
}

function pct(m: ModelViEnglish): string {
  return `${Math.round((m.english / m.translated) * 100)}%`;
}

export function viEnglishLines(tally: ViEnglishTally): string[] {
  return Object.entries(tally)
    .sort((a, b) => b[1].translated - a[1].translated)
    .map(([model, m]) => `${model}: ${m.english}/${m.translated} (${pct(m)})`);
}

export function evaluateViEnglish(
  tally: ViEnglishTally,
  alerted: ReadonlySet<string>
): HealthIssue[] {
  const issues: HealthIssue[] = [];
  for (const [model, m] of Object.entries(tally)) {
    if (m.translated < VI_ENGLISH_MIN_ROWS) continue;
    if (m.english / m.translated <= VI_ENGLISH_ALERT_RATE) continue;
    const key = viEnglishKey(model);
    if (alerted.has(key)) continue;
    issues.push({
      key,
      severity: "warning",
      title: "Vietnamese translations keep English",
      detail: `${model} left English in ${m.english} of ${m.translated} Vietnamese summaries in 24h (${pct(m)}, alert above ${VI_ENGLISH_ALERT_RATE * 100}%)`,
      evidence: viEnglishLines(tally),
    });
  }
  return issues;
}
