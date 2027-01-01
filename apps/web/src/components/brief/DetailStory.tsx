import { ArrowRight, ChevronDown } from "lucide-react";
import { useId } from "react";
import { recordRead } from "../../lib/analytics/reads";
import { track } from "../../lib/analytics/track";
import { type BriefStory, cardFace } from "../../lib/brief";
import { localizedTitle } from "../../lib/display-title";
import { shortTimeAgo } from "../../lib/lang";
import { plainClick } from "../../lib/plain-click";
import { usePrefs } from "../../lib/prefs";
import { type PlacedStory, tasteItem } from "../../lib/taste";
import { noteSignal } from "../../lib/taste-store";
import type { BriefCard, Lang, StoryCardText } from "../../lib/types";
import { Bi } from "../Bi";
import { CategoryLabel } from "../CategoryLabel";
import { KeywordText } from "../KeywordText";
import { StoryThumb } from "../StoryThumb";
import { TasteBar } from "../topics/TasteBar";
import { ViewCount } from "../ViewCount";
import { BriefReason } from "./BriefReason";
import { SourceNames, StorySourceLinks } from "./StorySourceLinks";
import { briefSources } from "./sources";

const SUMMARY =
  "text-[15px] leading-[1.5] text-muted-foreground min-[700px]:text-[14.5px] [&_.topic-ink]:font-medium";

/** Facts on one line, for every story but the first. */
function FactLine({
  facts,
  lang,
}: {
  facts: StoryCardText["facts"];
  lang: Lang;
}) {
  if (facts.length === 0) return null;
  return (
    <p
      lang={lang}
      className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13.5px] leading-[1.5] text-muted-foreground"
    >
      {facts.map((fact) => (
        <span key={`${fact.value} ${fact.label}`}>
          <b className="font-semibold tabular-nums text-kw-num">{fact.value}</b>{" "}
          {fact.label}
        </span>
      ))}
    </p>
  );
}

/** The first story's facts: under it on phones, beside it on a wide screen. */
function FactBox({
  facts,
  lang,
}: {
  facts: StoryCardText["facts"];
  lang: Lang;
}) {
  return (
    <dl
      lang={lang}
      className="col-span-full mt-3 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-muted px-4 py-3.5 transition-colors group-data-open/story:bg-background group-hover/story:bg-background motion-reduce:transition-none min-[900px]:col-span-1 min-[900px]:col-start-3 min-[900px]:row-[1/span_3] min-[900px]:mt-0 min-[900px]:grid-cols-[fit-content(50%)_minmax(0,1fr)] min-[900px]:content-center min-[900px]:items-baseline min-[900px]:px-6"
    >
      {facts.map((fact) => (
        <div
          key={`${fact.value} ${fact.label}`}
          className="min-w-0 min-[900px]:contents"
        >
          <dt className="break-words text-[17px] font-semibold leading-[1.3] tracking-[-0.01em] tabular-nums text-kw-num">
            {fact.value}
          </dt>
          <dd className="m-0 text-[13px] leading-[1.4] text-muted-foreground">
            {fact.label}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One story of the home card. It opens in place; the headline stays a link to
 *  the story's page for a new tab, or with no JavaScript. */
export function DetailStory({
  placed,
  rank,
  card,
  lead = false,
  lang,
  open,
  onToggle,
  onRead,
}: {
  placed: PlacedStory<BriefStory>;
  rank: number;
  card: BriefCard | undefined;
  lead?: boolean;
  lang: Lang;
  open: boolean;
  onToggle: () => void;
  /** Opens the story dialog. */
  onRead: () => void;
}) {
  const { prefs } = usePrefs();
  const panelId = useId();
  const { story } = placed;
  const { item, path } = story;
  const category = item?.category ?? null;
  const titles = prefs.briefView === "titles";
  const face = cardFace(story, card, lang, prefs);
  const { outlets, onX } = briefSources(item, card?.sources);
  const original = item?.title
    ? localizedTitle(
        {
          ...item,
          title: item.title,
          title_vi: null,
          source_lang: item.source_lang ?? "en",
        },
        "en"
      ).text
    : null;
  const time = item?.published_at ? shortTimeAgo(item.published_at, lang) : "";

  const ink = (text: string) => (
    <KeywordText text={text} tags={story.tags} ink category={category} />
  );
  const summary = face.summary && (
    <p lang={face.summary.lang} className={SUMMARY}>
      {ink(face.summary.text)}
    </p>
  );
  const inlineFacts = lead || titles ? 0 : 2;
  const factsLeft = lead && !titles ? [] : face.facts.slice(inlineFacts);
  // With no row to show, the headline goes straight to the dialog.
  const opens = Boolean(path && item);
  const chevron = opens && (
    <ChevronDown
      aria-hidden="true"
      className="ml-auto size-4 shrink-0 transition-transform duration-[250ms] group-data-open/story:rotate-180 motion-reduce:transition-none"
    />
  );

  return (
    <li
      data-open={open ? "" : undefined}
      className="group/story relative border-b border-border before:absolute before:-inset-x-2.5 before:inset-y-1 before:rounded-2xl before:bg-muted before:opacity-0 before:transition-opacity data-open:border-transparent data-open:before:opacity-100 hover:before:opacity-100 motion-reduce:before:transition-none"
    >
      <div
        className={`relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-3.5 min-[700px]:grid-rows-[auto_auto_1fr] min-[700px]:gap-x-[18px] min-[700px]:pl-[34px] ${
          titles ? "py-3" : "pt-4 pb-3.5"
        } ${
          lead && !titles && face.facts.length > 0
            ? "min-[900px]:grid-cols-[minmax(0,1fr)_auto_calc(50%-3px)]"
            : ""
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute left-0 text-[12px] leading-5 tabular-nums ${titles ? "top-3" : "top-4"} ${
            rank === 1 ? "font-bold text-accent" : "text-muted-foreground"
          }`}
        >
          {String(rank).padStart(2, "0")}
        </span>
        <div className="col-start-1 row-start-1 min-w-0">
          <span
            className={`block pl-7 text-[11px] uppercase leading-5 tracking-[0.07em] text-muted-foreground min-[700px]:pl-0 ${
              lead
                ? "mb-1"
                : "max-[699px]:mb-0.5 min-[700px]:mr-2.5 min-[700px]:inline"
            }`}
          >
            <CategoryLabel name={category} lang={lang} quiet />
          </span>
          <h3
            className={`break-words text-foreground ${
              lead
                ? "text-[22px] font-bold leading-[1.28] tracking-[-0.02em] min-[700px]:text-[24px]"
                : "text-[17px] font-semibold leading-[1.4] tracking-[-0.01em] min-[700px]:inline min-[700px]:text-[16px]"
            }`}
          >
            {path ? (
              <a
                href={path}
                lang={face.headline.lang}
                aria-expanded={opens ? open : undefined}
                aria-controls={opens ? panelId : undefined}
                data-keynav=""
                onClick={(e) => {
                  if (!plainClick(e)) return;
                  e.preventDefault();
                  if (opens) onToggle();
                  else onRead();
                }}
                className="after:absolute after:inset-0 after:z-[1] after:rounded-[14px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
              >
                {ink(face.headline.text)}
              </a>
            ) : (
              ink(face.headline.text)
            )}
          </h3>
          {face.second && (
            <p lang={face.second.lang} className="bi-second">
              {face.second.text}
            </p>
          )}
        </div>
        {titles ? (
          <span className="flex items-center text-muted-foreground">
            {chevron}
          </span>
        ) : (
          story.image && (
            <span
              className={`row-thumb col-start-2 row-start-1 self-start pt-0.5 ${
                lead
                  ? "min-[700px]:row-[1/span_2]"
                  : "min-[700px]:row-[1/span_3]"
              } ${
                prefs.briefView === "photos"
                  ? "[--thumb-size:92px]"
                  : lead
                    ? "[--thumb-size:76px] min-[700px]:[--thumb-size:84px]"
                    : "[--thumb-size:64px] min-[700px]:[--thumb-size:60px]"
              }`}
            >
              <StoryThumb
                variant="row"
                src={story.image}
                thumbItemId={story.imageItemId}
                priority={rank <= 6}
              />
            </span>
          )
        )}
        {!titles && (
          <>
            <div className="col-span-full mt-1.5 min-w-0 min-[700px]:col-span-1 min-[700px]:col-start-1">
              {summary}
              <FactLine
                facts={face.facts.slice(0, inlineFacts)}
                lang={face.headline.lang}
              />
            </div>
            {lead && face.facts.length > 0 && (
              <FactBox facts={face.facts} lang={face.headline.lang} />
            )}
            <div className="col-span-full mt-2 flex min-w-0 items-center gap-x-3 self-start text-[12.5px] leading-5 text-muted-foreground min-[700px]:col-span-1 min-[700px]:col-start-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <SourceNames links={[...outlets, ...onX]} />
                {time && (
                  <span className="shrink-0" suppressHydrationWarning>
                    {time}
                  </span>
                )}
                <ViewCount n={item?.views} lang={lang} tight />
                <BriefReason placed={placed} lang={lang} />
              </div>
              {chevron}
            </div>
          </>
        )}
      </div>
      {path && item && (
        <div
          id={panelId}
          className="invisible relative grid grid-rows-[0fr] transition-[grid-template-rows,visibility] duration-[280ms] ease-[cubic-bezier(0.2,0.7,0.2,1)] group-data-open/story:visible group-data-open/story:grid-rows-[1fr] motion-reduce:transition-none"
        >
          {/* The padding keeps focus rings inside the clipped box. */}
          <div className="-mx-1 min-h-0 overflow-hidden px-1 min-[700px]:ml-[30px]">
            <div className="flex max-w-[680px] flex-col gap-2.5 pb-4">
              {titles && summary}
              {face.more && (
                <p
                  lang={face.headline.lang}
                  className="text-[15px] leading-[1.5] text-body min-[700px]:text-[14.5px]"
                >
                  {face.more}
                </p>
              )}
              <FactLine facts={factsLeft} lang={face.headline.lang} />
              {original && original !== face.headline.text && (
                <p className="text-[13.5px] leading-[1.45] text-muted-foreground">
                  <Bi vi="Tiêu đề gốc" en="Original headline" inline />
                  <span
                    lang={item.source_lang ?? "en"}
                    className="block text-foreground"
                  >
                    {original}
                  </span>
                </p>
              )}
              <StorySourceLinks
                outlets={outlets}
                onX={onX}
                lang={lang}
                onOpen={() => {
                  noteSignal(tasteItem(item), "open");
                  track("source_click", {
                    item_id: item.id,
                    placement: "sources",
                  });
                  recordRead(item.id, "outbound");
                }}
              />
              <a
                href={path}
                onClick={(e) => {
                  if (!plainClick(e)) return;
                  e.preventDefault();
                  onRead();
                }}
                className="btn-link tap self-start"
              >
                <Bi vi="Đọc tin này" en="Read the story" inline />
                <ArrowRight aria-hidden="true" />
              </a>
              <TasteBar item={tasteItem(item)} lang={lang} />
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
