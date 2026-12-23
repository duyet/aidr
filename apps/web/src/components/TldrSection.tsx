import { tldrRows } from "@aidr/libs/reader-view";
import { Link } from "@tanstack/react-router";
import { type ReactElement, type ReactNode, useState } from "react";
import { type AidrLayout, DEFAULT_AIDR_LAYOUT } from "../lib/aidr-layout";
import { track } from "../lib/analytics/track";
import { dayOgDateParts } from "../lib/day-og";
import { timeAgo } from "../lib/lang";
import { type TldrCount, usePrefs } from "../lib/prefs";
import type { Lang, TldrBullet } from "../lib/types";
import { Bi } from "./Bi";
import { DayCardView } from "./DayCardPreview";
import { TldrBulletList } from "./TldrBulletList";
import {
  TldrCountSwitch,
  TldrMoreButton,
  TldrViewSwitch,
  useTldrCount,
} from "./TldrControls";

export function TldrSection({
  bullets,
  secondBullets = [],
  defaultCount,
  lang,
  totalStories,
  updatedAt,
  lastFetchedAt,
  topicByItemId,
  categoryByItemId,
  pathByItemId,
  tagsByItemId,
  imageByItemId,
  snapshotDate,
  layout = DEFAULT_AIDR_LAYOUT,
  layoutLabeled = false,
  dateHref,
  footerHint,
}: {
  bullets: TldrBullet[];
  secondBullets?: TldrBullet[];
  defaultCount: TldrCount;
  lang: Lang;
  totalStories: number;
  updatedAt: number;
  lastFetchedAt: number | null;
  topicByItemId?: Map<string, string>;
  categoryByItemId?: Map<string, string>;
  pathByItemId?: Map<string, string>;
  tagsByItemId?: Map<string, string[]>;
  imageByItemId?: Map<string, string>;
  snapshotDate?: string;
  layout?: AidrLayout;
  layoutLabeled?: boolean;
  dateHref?: string;
  footerHint?: ReactNode;
}): ReactElement | null {
  const { prefs, setPrefs } = usePrefs();
  const [cardWarm, setCardWarm] = useState(false);
  const count = useTldrCount(bullets.length, defaultCount);

  if (bullets.length === 0) return null;

  const hasCard = Boolean(snapshotDate && dateHref);
  const showImage = hasCard && prefs.tldrView === "image";

  const shown = bullets.slice(0, count.shown);
  const numbered = layout === "a";
  const dates = snapshotDate
    ? {
        vi: dayOgDateParts(snapshotDate, "vi"),
        en: dayOgDateParts(snapshotDate, "en"),
      }
    : null;
  const dateLine = (l: Lang) =>
    dates ? `${dates[l].weekday} · ${dates[l].monthYear}` : "";

  const secondTextByItemId = prefs.bilingual
    ? new Map(
        secondBullets.flatMap((b) =>
          b.item_ids?.[0] ? [[b.item_ids[0], b.text] as const] : []
        )
      )
    : undefined;

  return (
    <section
      className="my-3 overflow-hidden rounded-lg"
      data-aidr-layout={layout}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-[18px]">
        <div className="flex min-w-0 items-center gap-3">
          {dates ? (
            <>
              <span className="text-[28px] font-semibold leading-none tracking-[-0.03em] text-foreground tabular-nums">
                {dates[lang].day}
              </span>
              <span className="flex min-w-0 flex-col font-mono text-[11px] uppercase leading-[1.45] tracking-[0.1em]">
                <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rounded-full bg-signal"
                  />
                  AI;DR
                </span>
                {dateHref ? (
                  <a
                    href={dateHref}
                    className="truncate rounded-[6px] text-muted-foreground hover:text-foreground"
                  >
                    <Bi vi={dateLine("vi")} en={dateLine("en")} />
                  </a>
                ) : (
                  <Bi
                    className="truncate text-muted-foreground"
                    vi={dateLine("vi")}
                    en={dateLine("en")}
                  />
                )}
              </span>
            </>
          ) : (
            <h2 className="flex items-center gap-2 text-[20px] font-semibold leading-tight tracking-[-0.015em] text-foreground">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rounded-full bg-signal"
              />
              AI;DR{" "}
              <Bi
                className="font-mono text-[11px] font-normal uppercase tracking-[0.1em] text-muted-foreground"
                vi="24 giờ qua"
                en="past 24 hours"
              />
            </h2>
          )}
          {layoutLabeled && (
            <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              Layout {layout.toUpperCase()}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {hasCard ? (
            <TldrViewSwitch
              lang={lang}
              view={prefs.tldrView}
              onChange={(view) => {
                track("tldr_toggle", { view });
                setPrefs({ tldrView: view });
              }}
              onIntent={() => setCardWarm(true)}
            />
          ) : null}
          {count.selected && (
            <TldrCountSwitch
              lang={lang}
              options={count.options}
              selected={count.selected.nominal}
              onChange={count.setCount}
            />
          )}
        </div>
      </div>

      <div className="px-4 pt-1 pb-3 sm:px-[18px]">
        {snapshotDate && dateHref ? (
          <DayCardView
            date={snapshotDate}
            lang={lang}
            open={showImage}
            warm={cardWarm}
          />
        ) : null}
        <div hidden={showImage}>
          <TldrBulletList
            shown={shown}
            rows={tldrRows(prefs.tldrView)}
            layout={layout}
            numbered={numbered}
            lang={lang}
            topicByItemId={topicByItemId}
            categoryByItemId={categoryByItemId}
            pathByItemId={pathByItemId}
            tagsByItemId={tagsByItemId}
            imageByItemId={imageByItemId}
            secondTextByItemId={secondTextByItemId}
          />

          <TldrMoreButton {...count} />
        </div>
      </div>

      <TldrFooter
        totalStories={totalStories}
        updatedAt={updatedAt}
        lastFetchedAt={lastFetchedAt}
        className="px-4 sm:px-[18px]"
      >
        {footerHint}
      </TldrFooter>
    </section>
  );
}

/** The day's story count and when the feed was last read. */
export function TldrFooter({
  totalStories,
  updatedAt,
  lastFetchedAt,
  className = "",
  children,
}: {
  totalStories: number;
  updatedAt: number;
  lastFetchedAt: number | null;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`${className} flex items-center justify-between gap-3 py-2.5 text-[12px] text-muted-foreground tabular-nums`}
    >
      <span className="flex items-center gap-4">
        <Bi inline vi={`${totalStories} tin`} en={`${totalStories} stories`} />
        {children}
      </span>
      {lastFetchedAt ? (
        <Link
          to="/data"
          suppressHydrationWarning
          className="inline-flex items-center gap-1.5 rounded-[6px] hover:text-foreground"
        >
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-signal"
          />
          <Bi
            inline
            vi={`Cập nhật ${timeAgo(lastFetchedAt, updatedAt, "vi")}`}
            en={`Updated ${timeAgo(lastFetchedAt, updatedAt, "en")}`}
          />
        </Link>
      ) : (
        <Bi inline vi="Cập nhật lúc" en="News as of" />
      )}
    </div>
  );
}
