import { Eye } from "lucide-react";
import type { Lang } from "../lib/types";
import { formatViewCount } from "./view-count";

/**
 * The open count, in the same quiet style as the time beside it.
 * A tight line shows an eye and the short number; the full phrase stays
 * the accessible name. The count is omitted when it is missing or zero.
 */
export function ViewCount({
  n,
  lang,
  tight = false,
  separator = false,
  className = "",
}: {
  n: number | null | undefined;
  lang: Lang;
  /** Icon plus the short number. For a line that cannot wrap. */
  tight?: boolean;
  /** A leading dot, when something already sits on the line. */
  separator?: boolean;
  className?: string;
}) {
  const text = formatViewCount(n, lang);
  if (!text) return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums ${className}`}
      title={text.label}
    >
      {separator && (
        <span aria-hidden="true" className="shrink-0">
          ·
        </span>
      )}
      {tight ? (
        <>
          <Eye aria-hidden className="size-3 shrink-0" />
          <span aria-hidden>{text.short}</span>
          <span className="sr-only">{text.label}</span>
        </>
      ) : text.shown === text.label ? (
        <span>{text.shown}</span>
      ) : (
        <>
          <span aria-hidden>{text.shown}</span>
          <span className="sr-only">{text.label}</span>
        </>
      )}
    </span>
  );
}
