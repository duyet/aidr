import { ChevronDown, TrendingUp } from "lucide-react";
import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { pageType } from "../lib/analytics/landing";
import { recordRead } from "../lib/analytics/reads";
import { track } from "../lib/analytics/track";
import {
  ARTICLE_TITLE_TAG,
  FEED_TITLE_TAG,
  type StoryTitleTag,
} from "../lib/article-headings";
import { shortTimeAgo } from "../lib/lang";
import { usePrefs } from "../lib/prefs";
import { hnDiscussionUrl, publisherHost } from "../lib/publisher-host";
import type { RankMark } from "../lib/rank-marks";
import { storyPath } from "../lib/slug";
import { noteSignal } from "../lib/taste-store";
import { type TopicColor, topicColor } from "../lib/topic-color";
import type { FeedItem, Lang } from "../lib/types";
import { CategoryLabel } from "./CategoryLabel";
import { KeywordText } from "./KeywordText";
import { storySummaries, storyTitles } from "./row-text";
import { StoryDetail } from "./StoryDetail";
import { StoryThumb } from "./StoryThumb";
import { StoryVotes } from "./story/StoryVotes";
import { StoryDialog, usePreloadStoryDialog } from "./story-dialog/lazy";
import { ViewCount } from "./ViewCount";

export function anyVotes(
  items: readonly Pick<FeedItem, "vote_net">[]
): boolean {
  return items.some((item) => (item.vote_net ?? 0) > 0);
}

function StoryRowHeader({
  hasDetails,
  expanded,
  closeOnEscape,
  top,
  matchColor,
  onToggle,
  children,
}: {
  hasDetails: boolean;
  expanded: boolean;
  closeOnEscape: boolean;
  top: boolean;
  matchColor: TopicColor | null;
  onToggle: () => void;
  children: ReactNode;
}) {
  const band = expanded
    ? "bg-muted/60"
    : matchColor
      ? "topic-hl-row"
      : hasDetails
        ? "hover:bg-muted/60"
        : "";
  const className = `story-row group flex items-center gap-x-3.5 py-(--row-pad) scroll-my-16 -mx-3 rounded-lg px-3 focus-visible:-outline-offset-2 ${
    hasDetails ? "cursor-pointer" : ""
  } ${top ? "story-row-top" : ""} ${band}`;
  const style = matchColor
    ? ({
        "--tc-light": matchColor.light,
        "--tc-dark": matchColor.dark,
      } as CSSProperties)
    : undefined;

  if (hasDetails) {
    return (
      // biome-ignore lint/a11y/useSemanticElements: nested links; div+role=button
      <div
        className={className}
        style={style}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        data-keynav=""
        onClick={onToggle}
        onKeyDown={(e) => {
          if (
            e.key === "Enter" ||
            e.key === " " ||
            (e.key === "Escape" && expanded && closeOnEscape)
          ) {
            e.preventDefault();
            onToggle();
          }
        }}
      >
        {children}
      </div>
    );
  }

  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

export function StoryRow({
  item,
  index,
  lang,
  hot,
  defaultExpanded,
  selectedTag,
  titleAs = FEED_TITLE_TAG,
  showVotes = true,
  mark,
}: {
  item: FeedItem;
  index: number;
  lang: Lang;
  hot?: boolean;
  defaultExpanded?: boolean;
  selectedTag?: string | null;
  titleAs?: StoryTitleTag;
  showVotes?: boolean;
  mark?: RankMark;
}) {
  const TitleTag = titleAs;
  const { prefs } = usePrefs();
  const [expanded, setExpanded] = useState(defaultExpanded ?? false);
  const [dialogOpen, setDialogOpen] = useState(false);
  usePreloadStoryDialog();
  const [detail, setDetail] = useState<FeedItem | null>(null);
  const detailRequested = useRef(false);
  const langRef = useRef(lang);
  langRef.current = lang;
  const [seenLang, setSeenLang] = useState(lang);
  if (seenLang !== lang) {
    setSeenLang(lang);
    setDetail(null);
    detailRequested.current = false;
  }

  const loadDetail = (requestedLang: Lang) => {
    let stale = false;
    detailRequested.current = true;
    fetch(`/api/story${storyPath(item, requestedLang)}`)
      .then((res) => {
        if (res.ok) return res.json() as Promise<FeedItem>;
        if (res.status === 404) return null;
        throw new Error(`story ${res.status}`);
      })
      .then((full) => {
        if (stale || langRef.current !== requestedLang) return;
        setDetail(full ?? item);
      })
      .catch(() => {
        if (stale || langRef.current !== requestedLang) return;
        detailRequested.current = false;
        setDetail(item);
      });
    return () => {
      stale = true;
    };
  };

  useEffect(() => {
    if (!(expanded && item.lazyDetail && !detail)) return;
    return loadDetail(lang);
  }, [lang]);
  const [title, secondTitle] = storyTitles(item, lang, prefs);
  const newspaper = prefs.layout === "newspaper";
  const summaries =
    prefs.summaries || newspaper ? storySummaries(item, lang, prefs) : [];
  const hasDetails =
    Boolean(item.lazyDetail) ||
    Boolean(item.summary || item.summary_vi) ||
    item.tags.length > 0 ||
    item.sources.length > 0;
  useEffect(() => {
    if (defaultExpanded && hasDetails) recordRead(item.id, "open");
  }, []);
  const isMatch = Boolean(
    selectedTag &&
      (item.tags.some(
        (tag) => tag.toLowerCase() === selectedTag.toLowerCase()
      ) ||
        item.title.toLowerCase().includes(selectedTag.toLowerCase()) ||
        (item.title_vi?.toLowerCase().includes(selectedTag.toLowerCase()) ??
          false))
  );
  const matchColor = isMatch && selectedTag ? topicColor(selectedTag) : null;

  const toggleExpanded = () => {
    if (!hasDetails) return;
    if (
      !expanded &&
      !detailRequested.current &&
      (item.lazyDetail || item.content_log == null)
    ) {
      loadDetail(lang);
    }
    setExpanded(!expanded);
    if (!expanded) {
      track("story_view", {
        item_id: item.id,
        via: "row",
        page_type: pageType(window.location.pathname),
      });
      recordRead(item.id, "open", "act");
    }
  };

  const onTitleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    e.stopPropagation();
    if (
      !hasDetails ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    ) {
      return;
    }
    e.preventDefault();
    if (defaultExpanded) {
      toggleExpanded();
      return;
    }
    setDialogOpen(true);
    track("story_view", {
      item_id: item.id,
      via: "row",
      page_type: pageType(window.location.pathname),
    });
    recordRead(item.id, "open", "act");
  };

  const detailsOpen = expanded && hasDetails;
  const host = item.url ? publisherHost(item.url) : null;
  const hn = hnDiscussionUrl(item.hn_url);
  const time = Number.isFinite(item.published_at)
    ? shortTimeAgo(item.published_at, lang)
    : "";

  return (
    <div id={`item-${item.id}`}>
      <StoryRowHeader
        hasDetails={hasDetails}
        expanded={expanded}
        closeOnEscape={!defaultExpanded}
        top={index <= 3}
        matchColor={matchColor}
        onToggle={toggleExpanded}
      >
        <span className="story-rank flex w-7 shrink-0 items-baseline justify-end gap-0.5 self-start pt-[2px] text-right text-[12.5px] tabular-nums text-muted-foreground max-[699px]:hidden in-data-[layout=newspaper]:hidden">
          {hasDetails && (
            <ChevronDown
              data-testid="story-row-chevron"
              data-expanded={expanded ? "true" : "false"}
              aria-hidden="true"
              className={`story-row-chevron h-3.5 w-3.5 shrink-0 self-center text-quiet-foreground opacity-0 transition-[opacity,transform] group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none ${
                expanded ? "rotate-180 opacity-100" : ""
              }`}
            />
          )}
          {index}
        </span>
        <span className="story-body min-w-0 flex-1">
          <span
            className={`story-title block min-w-0 text-[15px] leading-[calc(var(--reader-leading,1.55)_-_0.175)] in-data-[layout=newspaper]:font-heading in-data-[layout=newspaper]:leading-[1.25] ${
              matchColor
                ? "topic-colored font-normal"
                : "font-normal text-foreground"
            }`}
          >
            <span className="line-clamp-2">
              {hot && (
                <TrendingUp
                  className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-accent"
                  role="img"
                  aria-label={
                    lang === "vi" ? "Tin hàng đầu hôm nay" : "Top story today"
                  }
                >
                  <title>
                    {lang === "vi" ? "Tin hàng đầu hôm nay" : "Top story today"}
                  </title>
                </TrendingUp>
              )}
              <TitleTag
                className={titleAs === ARTICLE_TITLE_TAG ? "inline" : undefined}
              >
                <a
                  href={storyPath(item, lang)}
                  lang={
                    title.fallbackFromEnglish
                      ? "en"
                      : prefs.bilingual
                        ? title.lang
                        : undefined
                  }
                  onClick={onTitleClick}
                  className="focus-visible:rounded-[6px]"
                >
                  <KeywordText
                    text={title.text}
                    tags={item.tags}
                    ink
                    category={item.category}
                  />
                </a>
              </TitleTag>
              {mark && (
                <span className="ml-1.5 align-middle rounded-full bg-accent/15 px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.08em] text-accent">
                  {mark === "new"
                    ? lang === "vi"
                      ? "Mới"
                      : "New"
                    : lang === "vi"
                      ? "Lên"
                      : "Up"}
                </span>
              )}
              {title.fallbackFromEnglish && (
                <span
                  className="ml-1.5 align-middle font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground"
                  title={
                    lang === "vi"
                      ? "Tiêu đề gốc tiếng Anh — chưa có bản dịch"
                      : "Original English title — no Vietnamese translation yet"
                  }
                >
                  EN
                </span>
              )}
            </span>
            {secondTitle && (
              <span
                lang={secondTitle.lang}
                className="bi-second line-clamp-1 in-data-[layout=newspaper]:font-sans"
              >
                {secondTitle.text}
              </span>
            )}
          </span>
          {summaries.map((s, i) => (
            <span
              key={s.lang}
              lang={s.lang}
              className={`row-summary mt-1 line-clamp-2 text-[13px] leading-[1.5] np-justify ${
                i === 0 ? "text-muted-foreground" : "bi-second"
              }`}
            >
              {s.text}
            </span>
          ))}
          <span className="story-meta mt-0.5 flex items-center gap-x-1.5 gap-y-0.5 whitespace-nowrap text-[12.5px] text-muted-foreground in-data-[layout=newspaper]:flex-wrap">
            {item.category ? (
              <CategoryLabel
                name={item.category}
                lang={lang}
                quiet
                className="shrink-0"
              />
            ) : null}
            {host && (
              <>
                {item.category && <span aria-hidden="true">·</span>}
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                    noteSignal(item, "open");
                    track("source_click", {
                      item_id: item.id,
                      placement: "row",
                    });
                    recordRead(item.id, "outbound");
                  }}
                  className="min-w-0 truncate hover:text-accent hover:underline"
                >
                  {host}
                </a>
              </>
            )}
            {hn && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={hn}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="hover:text-accent hover:underline"
                >
                  HN
                </a>
              </>
            )}
            {time && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="shrink-0 tabular-nums"
                  suppressHydrationWarning
                >
                  {time}
                </span>
              </>
            )}
            <ViewCount
              n={item.views}
              lang={lang}
              tight
              separator={Boolean(item.category || host || hn || time)}
            />
          </span>
        </span>
        {prefs.thumbs && !newspaper && item.image_url && (
          <span className="row-thumb shrink-0">
            <StoryThumb
              variant="row"
              src={item.image_url}
              itemId={item.id}
              lang={lang}
            />
          </span>
        )}
        {showVotes && prefs.votes && (
          <span className="story-score flex w-11 shrink-0 items-center justify-end">
            {!detailsOpen && (
              <StoryVotes
                itemId={item.id}
                voteNet={item.vote_net ?? 0}
                lang={lang}
              />
            )}
          </span>
        )}
      </StoryRowHeader>

      {detailsOpen && (
        <div className="mb-2 overflow-hidden rounded-lg bg-card px-4 py-4 md:px-5 md:py-5">
          <StoryDetail item={detail ?? item} lang={lang} showVotes />
          {item.lazyDetail && !detail && (
            <p className="mt-3 text-xs text-muted-foreground">
              {lang === "vi" ? "Đang tải…" : "Loading…"}
            </p>
          )}
        </div>
      )}
      {dialogOpen && (
        <StoryDialog
          idPrefix={item.id}
          lang={lang}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </div>
  );
}
