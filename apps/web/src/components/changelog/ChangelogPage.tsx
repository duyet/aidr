import { Link } from "@tanstack/react-router";
import { ChevronDown, Rss, Search, SlidersHorizontal } from "lucide-react";
import { type ReactElement, useEffect, useMemo, useState } from "react";
import { CHANGELOG_ENTRIES } from "../../lib/changelog/entries";
import { CHANGELOG_FEED_PATH } from "../../lib/changelog/feed-path";
import {
  type ChangelogFilters,
  EMPTY_FILTERS,
  type Facet,
  type FilterGroup,
  facets,
  hasFilters,
  matchesFilters,
  parseFilters,
  toggleFilter,
  writeFilters,
} from "../../lib/changelog/filter";
import {
  PRODUCT_LABEL,
  STAGE_LABEL,
  TOPIC_LABEL,
} from "../../lib/changelog/taxonomy";
import type {
  ChangelogEntry,
  ChangelogProduct,
  ChangelogStage,
} from "../../lib/changelog/types";
import { EYEBROW, PAGE_TITLE } from "../../lib/page-style";
import { ImageZoom } from "../story/ImageZoom";

export const CHANGELOG_DESCRIPTION =
  "What changed in AI;DR, newest first: the website, the models and ranking, the API and MCP server, the iPhone app, the Chrome extension, and the email and Telegram posts.";

const COPY = {
  title: "Changelog",
  search: "Search updates",
  filter: "Filter",
  clear: "Clear filters",
  rss: "Get updates by RSS",
  releases: "Release notes and films",
  none: "No update matches. Try fewer filters.",
  details: "Read the release notes",
  more: "more",
  shown: "updates",
};

const GROUP_LABEL: Record<FilterGroup, string> = {
  stage: "Stage",
  product: "Product",
  topic: "Feature",
  model: "Model",
};

const FACETS: Facet[] = facets(CHANGELOG_ENTRIES);
const NEWEST_DATE = CHANGELOG_ENTRIES[0]?.date;
const ITEM_PREVIEW = 5;
const CHIP_PREVIEW = 4;

const CHIP =
  "inline-flex items-center rounded-full border border-border px-2.5 py-0.5 text-[12px] leading-5 text-muted-foreground";

function optionLabel(group: FilterGroup, value: string): string {
  if (group === "stage") return STAGE_LABEL[value as ChangelogStage];
  if (group === "product") return PRODUCT_LABEL[value as ChangelogProduct];
  if (group === "topic") return TOPIC_LABEL[value];
  return value;
}

/** "Dec 10, 2026", or "December 2026" for a note that only has its month. */
export function formatChangelogDate(date: string): string {
  const monthOnly = date.length === 7;
  return new Date(
    `${monthOnly ? `${date}-01` : date}T00:00:00Z`
  ).toLocaleDateString(
    "en-US",
    monthOnly
      ? { month: "long", year: "numeric", timeZone: "UTC" }
      : { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
  );
}

function Screenshots({
  entry,
  onZoom,
}: {
  entry: ChangelogEntry;
  onZoom: (src: string) => void;
}): ReactElement | null {
  if (entry.images.length === 0) return null;
  return (
    <ul className="mt-3 flex gap-2.5 overflow-x-auto pb-2">
      {entry.images.map((image) => (
        <li key={image.src} className="shrink-0">
          <a
            href={image.src}
            onClick={(event) => {
              event.preventDefault();
              onZoom(image.src);
            }}
            className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={image.src}
              width={image.width}
              height={image.height}
              alt={image.alt}
              loading="lazy"
              decoding="async"
              className="h-44 w-auto rounded-lg border border-border bg-muted"
            />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Items({ entry }: { entry: ChangelogEntry }): ReactElement | null {
  const lines = entry.items.map((item) => item.en);
  if (lines.length === 0) return null;
  const list = (part: string[]) => (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-[1.55] text-body marker:text-muted-foreground">
      {part.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
  const rest = lines.slice(ITEM_PREVIEW);
  return (
    <>
      {list(lines.slice(0, ITEM_PREVIEW))}
      {rest.length > 0 ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-[13px] font-medium text-accent">
            +{rest.length} {COPY.more}
          </summary>
          {list(rest)}
        </details>
      ) : null}
    </>
  );
}

function Chips({ entry }: { entry: ChangelogEntry }): ReactElement {
  const chips = [
    STAGE_LABEL[entry.stage],
    PRODUCT_LABEL[entry.product],
    ...(entry.version ? [`v${entry.version}`] : []),
    ...entry.topics.map((topic) => TOPIC_LABEL[topic]),
    ...entry.models,
  ];
  const rest = chips.slice(CHIP_PREVIEW);
  return (
    <div className="mt-3 flex flex-wrap items-start gap-1.5">
      {chips.slice(0, CHIP_PREVIEW).map((chip, i) => (
        <span
          key={chip}
          className={i === 0 ? `${CHIP} bg-muted text-foreground` : CHIP}
        >
          {chip}
        </span>
      ))}
      {rest.length > 0 ? (
        <details className="group contents">
          <summary
            className={`${CHIP} cursor-pointer list-none group-open:hidden`}
          >
            +{rest.length}
          </summary>
          {rest.map((chip) => (
            <span key={chip} className={CHIP}>
              {chip}
            </span>
          ))}
        </details>
      ) : null}
    </div>
  );
}

function Entry({
  entry,
  hidden,
  onZoom,
}: {
  entry: ChangelogEntry;
  hidden: boolean;
  onZoom: (src: string) => void;
}): ReactElement {
  const newest = entry.date === NEWEST_DATE;
  return (
    <li
      id={entry.id}
      hidden={hidden}
      className="relative scroll-mt-24 pb-9 pl-7 last:pb-0"
    >
      <span
        aria-hidden
        className={
          "absolute top-[5px] -left-[5px] size-[9px] rounded-full border border-accent " +
          (newest ? "bg-accent" : "bg-background")
        }
      />
      <time dateTime={entry.date} className={`${EYEBROW} block tabular-nums`}>
        {formatChangelogDate(entry.date)}
      </time>
      <h2 className="mt-1.5 text-[18px] font-semibold leading-[1.3] tracking-[-0.015em] text-foreground">
        <a href={`#${entry.id}`} className="hover:text-accent">
          {entry.title}
        </a>
      </h2>
      {entry.text ? (
        <p className="mt-1.5 text-[15px] leading-[1.6] text-body">
          {entry.text}
        </p>
      ) : null}
      <Items entry={entry} />
      <Screenshots entry={entry} onZoom={onZoom} />
      {entry.href ? (
        <a
          href={`${entry.href}?lang=en`}
          className="mt-2.5 inline-block text-[13px] font-medium text-accent"
        >
          {COPY.details} →
        </a>
      ) : null}
      <Chips entry={entry} />
    </li>
  );
}

function FilterPanel({
  filters,
  onToggle,
}: {
  filters: ChangelogFilters;
  onToggle: (group: FilterGroup, value: string) => void;
}): ReactElement {
  return (
    <div className="border-b border-border">
      {FACETS.map((facet) => (
        <details
          key={facet.group}
          open={facet.group === "stage" || facet.group === "product"}
          className="group border-t border-border"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between py-3 text-[14px] font-medium text-foreground [&::-webkit-details-marker]:hidden">
            {GROUP_LABEL[facet.group]}
            <ChevronDown
              aria-hidden
              className="size-4 text-muted-foreground transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="space-y-0.5 pb-3">
            {facet.options.map((option) => (
              <li key={option.value}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-md py-1 text-[14px] text-body hover:text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-[var(--accent)]"
                    checked={filters[facet.group].includes(option.value)}
                    onChange={() => onToggle(facet.group, option.value)}
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {optionLabel(facet.group, option.value)}
                  </span>
                  <span className="text-[12px] tabular-nums text-muted-foreground">
                    {option.count}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export function ChangelogPage(): ReactElement {
  const [filters, setFilters] = useState<ChangelogFilters>(EMPTY_FILTERS);
  const [panelOpen, setPanelOpen] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);

  // The server renders every entry. The URL's filters apply after hydration,
  // so the cached page is the same for every filtered link.
  useEffect(() => {
    const fromUrl = parseFilters(window.location.search);
    if (hasFilters(fromUrl)) setFilters(fromUrl);
  }, []);

  const apply = (next: ChangelogFilters) => {
    setFilters(next);
    const url = new URL(window.location.href);
    writeFilters(url.searchParams, next);
    window.history.replaceState(window.history.state, "", url);
  };

  const visible = useMemo(
    () =>
      new Set(
        CHANGELOG_ENTRIES.filter((entry) => matchesFilters(entry, filters)).map(
          (entry) => entry.id
        )
      ),
    [filters]
  );
  const active = hasFilters(filters);

  return (
    // The page is English only; the site chrome around it may not be.
    <div
      lang="en"
      className="pt-5 pb-10 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-x-14"
    >
      <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
        <h1 className={PAGE_TITLE}>{COPY.title}</h1>
        <p className="mt-2 text-[15px] leading-[1.6] text-muted-foreground">
          {CHANGELOG_DESCRIPTION}
        </p>
        <label className="relative mt-5 block">
          <span className="sr-only">{COPY.search}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={filters.q}
            onChange={(event) => apply({ ...filters, q: event.target.value })}
            placeholder={COPY.search}
            className="h-10 w-full rounded-lg border border-border bg-card pr-3 pl-9 text-[14px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <div className="mt-5 flex items-center justify-between">
          <button
            type="button"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen(!panelOpen)}
            className="inline-flex items-center gap-2 text-[14px] font-semibold text-foreground lg:pointer-events-none"
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            {COPY.filter}
            <ChevronDown
              aria-hidden
              className={
                "size-4 text-muted-foreground transition-transform lg:hidden " +
                (panelOpen ? "rotate-180" : "")
              }
            />
          </button>
          {active ? (
            <button
              type="button"
              onClick={() => apply(EMPTY_FILTERS)}
              className="text-[13px] font-medium text-accent"
            >
              {COPY.clear}
            </button>
          ) : null}
        </div>
        <div className={`${panelOpen ? "" : "hidden "}mt-2 lg:block`}>
          <FilterPanel
            filters={filters}
            onToggle={(group, value) =>
              apply(toggleFilter(filters, group, value))
            }
          />
        </div>
        <div className="mt-4 flex flex-col items-start gap-2 text-[13px]">
          <a
            href={`${CHANGELOG_FEED_PATH}?lang=en`}
            className="inline-flex items-center gap-1.5 font-medium text-accent"
          >
            <Rss aria-hidden className="size-3.5" />
            {COPY.rss}
          </a>
          <Link
            to="/release"
            search={{ lang: "en" }}
            className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            {COPY.releases}
          </Link>
        </div>
      </aside>

      <div className="mt-8 min-w-0 lg:mt-2">
        <p className={`${EYEBROW} tabular-nums`} aria-live="polite">
          {visible.size} {COPY.shown}
        </p>
        {visible.size === 0 ? (
          <p className="mt-6 text-[15px] text-muted-foreground">{COPY.none}</p>
        ) : null}
        <ol className="mt-5 ml-[5px] border-l border-border">
          {CHANGELOG_ENTRIES.map((entry) => (
            <Entry
              key={entry.id}
              entry={entry}
              hidden={!visible.has(entry.id)}
              onZoom={setZoom}
            />
          ))}
        </ol>
      </div>
      {zoom ? <ImageZoom src={zoom} onClose={() => setZoom(null)} /> : null}
    </div>
  );
}
