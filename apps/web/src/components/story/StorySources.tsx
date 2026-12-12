import { ExternalLink } from "lucide-react";
import { useId } from "react";
import { recordRead } from "../../lib/analytics/reads";
import { track } from "../../lib/analytics/track";
import { publisherHost } from "../../lib/publisher-host";
import type { FeedItem, ItemSource, Lang } from "../../lib/types";
import { fmtTime } from "./lib";

export function safeSourceUrl(value: string | null): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function sourceLabel(kind: string, lang: Lang) {
  if (kind === "discussion") {
    return lang === "vi" ? "THẢO LUẬN" : "DISCUSSION";
  }
  return kind.toUpperCase();
}

function sourceLinkLabel(kind: string, lang: Lang) {
  if (kind === "support") {
    return lang === "vi" ? "Mở nguồn hỗ trợ" : "Open supporting source";
  }
  if (kind === "discussion") {
    return lang === "vi" ? "Mở thảo luận" : "Open discussion";
  }
  return lang === "vi" ? "Mở nguồn" : "Open source";
}

function InlineDivider() {
  return (
    <span aria-hidden="true" className="text-border">
      {" · "}
    </span>
  );
}

function hasTimestamp(
  source: ItemSource
): source is ItemSource & { posted_at: number } {
  return Boolean(source.posted_at);
}

export function hasRowContent(source: ItemSource): boolean {
  if (source.author) return true;
  if (hasTimestamp(source)) return true;
  if (source.quote) return true;
  return safeSourceUrl(source.url) != null;
}

export function SourceRow({
  source,
  lang,
  itemId,
}: {
  source: FeedItem["sources"][number];
  lang: Lang;
  itemId: string;
}) {
  const kind = source.kind || "source";
  const href = safeSourceUrl(source.url);
  const host = publisherHost(href);
  const linkLabel = sourceLinkLabel(kind, lang);
  const roleTone =
    kind === "source"
      ? "text-foreground"
      : kind === "support"
        ? "text-foreground/80"
        : "text-muted-foreground";

  return (
    <li className="flex items-center gap-x-1.5 text-[calc(12px*var(--reader-font-size,1))] leading-none">
      <span
        className={`shrink-0 rounded-full border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${roleTone}`}
      >
        {sourceLabel(kind, lang)}
      </span>
      <span className="min-w-0 flex-1 truncate [overflow-wrap:anywhere]">
        {source.author && <span className="font-medium">{source.author}</span>}
        {hasTimestamp(source) && (
          <>
            {source.author && <InlineDivider />}
            <time
              dateTime={new Date(source.posted_at * 1000).toISOString()}
              className="text-[calc(11px*var(--reader-font-size,1))] text-muted-foreground tabular-nums"
            >
              {fmtTime(source.posted_at, lang)}
            </time>
          </>
        )}
        {source.quote && (
          <>
            {(source.author || hasTimestamp(source)) && <InlineDivider />}
            <span className="text-muted-foreground">“{source.quote}”</span>
          </>
        )}
        {href && (
          <span
            data-source-meta-unit
            className="inline-block max-w-full whitespace-nowrap align-baseline"
          >
            {(source.author || source.posted_at || source.quote) && (
              <InlineDivider />
            )}
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                track("source_click", {
                  item_id: itemId,
                  placement: "sources",
                });
                recordRead(itemId, "outbound");
              }}
              className="whitespace-normal [overflow-wrap:anywhere] font-medium text-accent underline decoration-border underline-offset-2 hover:decoration-accent focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-label={`${linkLabel}: ${host ?? href}`}
            >
              <ExternalLink
                aria-hidden="true"
                className="mr-0.5 inline h-3 w-3 align-[-0.12em]"
              />
              {host ?? linkLabel}
            </a>
          </span>
        )}
      </span>
    </li>
  );
}

export function StorySources({
  sources,
  lang,
  itemId,
}: {
  sources: FeedItem["sources"];
  lang: Lang;
  itemId: string;
}) {
  const headingId = useId();
  if (sources.length === 0) return null;

  const renderable = sources.filter(hasRowContent);

  return (
    <section
      aria-labelledby={headingId}
      className="not-typeset border-t border-border pt-4"
    >
      <h2
        id={headingId}
        className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
      >
        {lang === "vi" ? "Nguồn chính" : "Key sources"}
      </h2>
      {renderable.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {lang === "vi"
            ? "Chưa có thông tin chi tiết về nguồn."
            : "No source details are available yet."}
        </p>
      ) : (
        <ol className="mt-2 list-none space-y-1">
          {renderable.map((source, index) => (
            <SourceRow
              key={`${source.kind}-${source.url ?? source.author ?? "source"}-${index}`}
              source={source}
              lang={lang}
              itemId={itemId}
            />
          ))}
        </ol>
      )}
    </section>
  );
}
