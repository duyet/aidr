import { USER_SOURCE_ID } from "./sources/catalog.js";

export type SourceSkipReason =
  /** The fetch itself failed: non-2xx, timeout, or a thrown transport error. */
  | "fetch_failed"
  /** The host refused the Worker: 401/403/429/451 or a challenge page. */
  | "blocked"
  /** 2xx with a feed-shaped content type, but nothing parseable came out. */
  | "parse_failed"
  /** Parsed fine; simply nothing inside the ingest since-window. */
  | "empty"
  /** Delivered items, and every one of them fell below the relevance floor. */
  | "all_rejected_below_relevance"
  /** The row is `enabled = 0`; it was not fetched at all. */
  | "disabled";

export const SOURCE_SKIP_REASONS: readonly SourceSkipReason[] = [
  "fetch_failed",
  "blocked",
  "parse_failed",
  "empty",
  "all_rejected_below_relevance",
  "disabled",
];

export interface SourceRunHealth {
  fetched: number;
  scored: number;
  accepted: number;
  rejected: number;
  merged: number;
  skipReason: SourceSkipReason | "";
  emptyRuns: number;
  failedRuns: number;
}

export function emptySourceHealth(): SourceRunHealth {
  return {
    fetched: 0,
    scored: 0,
    accepted: 0,
    rejected: 0,
    merged: 0,
    skipReason: "",
    emptyRuns: 0,
    failedRuns: 0,
  };
}

export function parseSourceHealth(value: unknown): SourceRunHealth | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? v : 0;
  const reason =
    typeof raw.skipReason === "string" &&
    (SOURCE_SKIP_REASONS as readonly string[]).includes(raw.skipReason)
      ? (raw.skipReason as SourceSkipReason)
      : "";
  return {
    fetched: num(raw.fetched),
    scored: num(raw.scored),
    accepted: num(raw.accepted),
    rejected: num(raw.rejected),
    merged: num(raw.merged),
    skipReason: reason,
    emptyRuns: num(raw.emptyRuns),
    failedRuns: num(raw.failedRuns),
  };
}

export function nextEmptyRuns(previous: number, fetched: number): number {
  if (fetched > 0) return 0;
  return Math.max(0, Math.floor(previous)) + 1;
}

export function nextFailedRuns(
  previous: number,
  skipReason: SourceSkipReason | ""
): number {
  if (skipReason !== "fetch_failed" && skipReason !== "blocked") return 0;
  return Math.max(0, Math.floor(previous)) + 1;
}

export function resolveSkipReason(input: {
  failure?: "fetch_failed" | "blocked" | "parse_failed";
  fetched: number;
  newItems: number;
  rejected: number;
}): SourceSkipReason | "" {
  if (input.fetched > 0) {
    return input.newItems > 0 && input.rejected >= input.newItems
      ? "all_rejected_below_relevance"
      : "";
  }
  if (input.failure) return input.failure;
  return "empty";
}

export function carrySourceEmptyRuns(
  current: Record<string, SourceRunHealth>,
  previous: Record<string, SourceRunHealth>,
  pushIds: ReadonlySet<string> = new Set()
): Record<string, SourceRunHealth> {
  const out: Record<string, SourceRunHealth> = {};
  for (const [id, health] of Object.entries(current)) {
    out[id] = {
      ...health,
      emptyRuns:
        pushIds.has(id) || id === USER_SOURCE_ID
          ? 0
          : nextEmptyRuns(previous[id]?.emptyRuns ?? 0, health.fetched),
      failedRuns:
        pushIds.has(id) || id === USER_SOURCE_ID
          ? 0
          : nextFailedRuns(previous[id]?.failedRuns ?? 0, health.skipReason),
    };
  }
  return out;
}

export interface SourceStreaks {
  emptyRuns: number;
  failedRuns: number;
}

export function parsePreviousStreaks(
  statsJson: unknown
): Record<string, SourceStreaks> {
  if (typeof statsJson !== "string" || !statsJson) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(statsJson);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object") return {};
  const health = (parsed as Record<string, unknown>).sourceHealth;
  if (!health || typeof health !== "object" || Array.isArray(health)) return {};
  const out: Record<string, SourceStreaks> = {};
  for (const [id, value] of Object.entries(health as Record<string, unknown>)) {
    const row = parseSourceHealth(value);
    if (row) out[id] = { emptyRuns: row.emptyRuns, failedRuns: row.failedRuns };
  }
  return out;
}

export function describeSkipReason(reason: SourceSkipReason | ""): string {
  switch (reason) {
    case "":
      return "";
    case "fetch_failed":
      return "fetch failed";
    case "blocked":
      return "blocked by the host";
    case "parse_failed":
      return "feed unparseable";
    case "empty":
      return "no items in window";
    case "all_rejected_below_relevance":
      return "all rejected below relevance";
    case "disabled":
      return "disabled";
  }
}
