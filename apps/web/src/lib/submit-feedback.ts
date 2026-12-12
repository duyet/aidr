import type { Lang } from "./types";

const UNSAFE_DETAIL = /[<>]|\{\s*"|^\s*[[{]|^\s*(?:<!doctype|\{|\[)/i;

const MAX_DETAIL_LENGTH = 160;

const HINTS: Array<[RegExp, Record<Lang, string>]> = [
  [
    /only html requests are supported here|invariant failed|start context/i,
    {
      en: "The page is out of date. Reload and try again.",
      vi: "Trang đã cũ. Hãy tải lại rồi thử lại.",
    },
  ],
  [
    /failed to fetch|network ?error|load failed/i,
    {
      en: "Could not reach the server. Check your connection and try again.",
      vi: "Không kết nối được máy chủ. Hãy kiểm tra kết nối rồi thử lại.",
    },
  ],
  [
    /^unauthoriz|unauthorized|forbidden|sign ?in required|session expired/i,
    {
      en: "Sign in again to submit a story.",
      vi: "Hãy đăng nhập lại để gửi bài.",
    },
  ],
];

const GENERIC: Record<Lang, string> = {
  en: "Could not submit. Please try again.",
  vi: "Không gửi được. Vui lòng thử lại.",
};

function isSafeDetail(detail: string): boolean {
  const trimmed = detail.trim();
  if (!trimmed || trimmed.length > MAX_DETAIL_LENGTH) return false;
  if (UNSAFE_DETAIL.test(trimmed)) return false;
  return true;
}

function detailOf(err: unknown): string | null {
  if (typeof err === "string") return isSafeDetail(err) ? err.trim() : null;
  if (err instanceof Error) {
    return isSafeDetail(err.message) ? err.message.trim() : null;
  }
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    for (const key of ["message", "error"] as const) {
      const value = record[key];
      if (typeof value === "string" && isSafeDetail(value)) {
        return value.trim();
      }
    }
  }
  return null;
}

function localized(copy: Record<Lang, string>, lang: Lang): string {
  return copy[lang] ?? copy.en;
}

export function submitErrorMessage(err: unknown, lang: Lang): string {
  const detail = detailOf(err);

  if (detail) {
    for (const [pattern, copy] of HINTS) {
      if (pattern.test(detail)) return localized(copy, lang);
    }
    return detail;
  }

  for (const [pattern, copy] of HINTS) {
    if (pattern.test(describe(err))) return localized(copy, lang);
  }
  return localized(GENERIC, lang);
}

function describe(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    return [record.error, record.message, record.code]
      .filter((part): part is string => typeof part === "string")
      .join(" ");
  }
  return String(err);
}

export function isSubmittedId(value: unknown): value is { id: string } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { id?: unknown }).id === "string" &&
    (value as { id: string }).id.length > 0
  );
}
