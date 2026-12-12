import { Button } from "@ui-sdk/react/button";
import { Heart, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { homepageFeedUrl } from "../../lib/homepage-feed";
import {
  INTEREST_IDS,
  INTEREST_TITLES,
  type InterestId,
  matchesInterest,
} from "../../lib/interests";
import { usePrefs } from "../../lib/prefs";
import {
  applyInterview,
  type InterviewAnswer,
  type InterviewCard,
  type InterviewRead,
  interviewDeck,
  interviewRead,
  tasteDay,
} from "../../lib/taste";
import { getTaste, setTaste } from "../../lib/taste-store";
import type { FeedItem, FeedResponse, Lang } from "../../lib/types";

const CHIP =
  "rounded-full border border-input px-3 py-1.5 text-[12.5px] font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** How long a card takes to leave, in ms. */
export const CARD_LEAVE_MS = 180;

const LEAVING: Record<InterviewAnswer, string> = {
  like: "translateX(55%) rotate(7deg)",
  hide: "translateX(-55%) rotate(-7deg)",
  skip: "translateY(-10%)",
};

/** Vietnamese topic names hold "và" themselves, so they take commas only. */
function joined(names: string[], lang: Lang): string {
  if (lang === "vi" || names.length < 2) return names.join(", ");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** What the taste test learned, as one sentence in the reader's language. */
export function tasteSummary(read: InterviewRead, lang: Lang): string {
  const names = (ids: InterestId[]) =>
    joined(
      ids.map((id) => INTEREST_TITLES[id][lang]),
      lang
    );
  const more = names(read.more);
  const less = names(read.less);
  if (lang === "vi") {
    if (more && less) return `Bạn nghiêng về ${more}. ${less} thì ít thôi.`;
    if (more) return `Bạn nghiêng về ${more}.`;
    if (less) return `Bạn muốn bớt tin về ${less}.`;
    return "Mình chưa đoán được gu của bạn.";
  }
  if (more && less) return `You lean toward ${more}. ${less}, not so much.`;
  if (more) return `You lean toward ${more}.`;
  if (less) return `You'd rather skip ${less}.`;
  return "I couldn't read you yet.";
}

function calm(): boolean {
  return (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

type Deck = FeedItem[] | "loading" | "none";

/**
 * The taste test: a few of today's stories, one at a time, Like, Hide or
 * Skip, then what it learned for the reader to edit. Nothing is saved until
 * "Looks right", and nothing is sent (`ph-no-capture`).
 */
export function TasteTest({
  lang,
  onDone,
}: {
  lang: Lang;
  onDone: () => void;
}) {
  const { prefs, setPrefs } = usePrefs();
  const [deck, setDeck] = useState<Deck>("loading");
  const [cards, setCards] = useState<InterviewCard[]>([]);
  const [leaving, setLeaving] = useState<InterviewAnswer | null>(null);
  const [kept, setKept] = useState<InterviewRead | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = (en: string, vi: string) => (lang === "vi" ? vi : en);

  useEffect(() => {
    let live = true;
    fetch(homepageFeedUrl({ days: "2" }, lang))
      .then((res) => (res.ok ? (res.json() as Promise<FeedResponse>) : null))
      .then((feed) => {
        if (!live) return;
        const dealt = interviewDeck(feed?.days ?? [], lang);
        setDeck(dealt.length > 0 ? dealt : "none");
      })
      .catch(() => live && setDeck("none"));
    return () => {
      live = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [lang]);

  if (deck === "loading") {
    return (
      <p className="text-[12.5px] text-muted-foreground" aria-live="polite">
        {t("Dealing today's stories…", "Đang chọn tin hôm nay…")}
      </p>
    );
  }
  if (deck === "none") {
    return (
      <p className="text-[12.5px] text-muted-foreground">
        {t(
          "Not enough stories yet today for a taste test. Pick topics instead.",
          "Hôm nay chưa đủ tin để thử gu. Bạn chọn chủ đề nhé."
        )}
      </p>
    );
  }

  const story = deck[cards.length];

  function settle(answer: InterviewAnswer) {
    const next = [...cards, { item: story, answer }];
    setLeaving(null);
    setCards(next);
    if (next.length === deck.length) setKept(interviewRead(next));
  }

  function answer(given: InterviewAnswer) {
    if (leaving || !story) return;
    if (calm()) return settle(given);
    setLeaving(given);
    timer.current = setTimeout(() => settle(given), CARD_LEAVE_MS);
  }

  function restart() {
    setCards([]);
    setKept(null);
  }

  function save(read: InterviewRead) {
    const out = applyInterview(
      getTaste(),
      prefs,
      cards,
      read,
      tasteDay(Date.now())
    );
    setTaste(out.profile);
    setPrefs({ interests: out.interests });
    onDone();
  }

  if (kept) {
    const drop = (side: keyof InterviewRead, id: InterestId) =>
      setKept({ ...kept, [side]: kept[side].filter((other) => other !== id) });
    const row = (side: keyof InterviewRead, label: string) =>
      kept[side].length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[12.5px] text-muted-foreground">{label}</span>
          {kept[side].map((id) => (
            <Button
              key={id}
              className={CHIP}
              onClick={() => drop(side, id)}
              aria-label={t(
                `Remove ${INTEREST_TITLES[id].en}`,
                `Bỏ ${INTEREST_TITLES[id].vi}`
              )}
            >
              {INTEREST_TITLES[id][lang]} <span aria-hidden="true">×</span>
            </Button>
          ))}
        </div>
      );
    return (
      <div className="ph-no-capture flex flex-col gap-3">
        <h3 className="text-[15px] font-semibold">
          {t("Here's my read on you", "Mình đoán gu của bạn thế này")}
        </h3>
        <p className="text-[14px] leading-snug" aria-live="polite">
          {tasteSummary(kept, lang)}
        </p>
        {row("more", t("More of", "Nhiều hơn"))}
        {row("less", t("Less of", "Ít hơn"))}
        <div className="flex gap-2">
          <Button className="btn-soft" onClick={() => save(kept)}>
            {t("Looks right", "Đúng rồi")}
          </Button>
          <Button className="btn-soft" onClick={restart}>
            {t("Start over", "Làm lại")}
          </Button>
        </div>
      </div>
    );
  }

  const vi = lang === "vi";
  const topic = INTEREST_IDS.find((id) => matchesInterest(story, id));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys are a shortcut for the three buttons below
    <div
      className="ph-no-capture flex flex-col gap-3"
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") answer("like");
        else if (event.key === "ArrowLeft") answer("hide");
        else if (event.key === "ArrowDown") answer("skip");
      }}
    >
      <p className="text-[12.5px] text-muted-foreground">
        {t(
          `${deck.length} stories from today. Like the ones you'd read, hide the ones you wouldn't.`,
          `${deck.length} tin hôm nay. Thích tin bạn sẽ đọc, ẩn tin bạn sẽ bỏ qua.`
        )}
      </p>
      <div className="relative pb-2">
        {[2, 1].map(
          (depth) =>
            cards.length + depth < deck.length && (
              <div
                key={depth}
                aria-hidden="true"
                className="absolute inset-0 rounded-2xl border border-border bg-card"
                style={{
                  transform: `translateY(${depth * 5}px) scale(${1 - depth * 0.035})`,
                }}
              />
            )
        )}
        <article
          key={story.id}
          aria-label={t(
            `Story ${cards.length + 1} of ${deck.length}`,
            `Tin ${cards.length + 1} trên ${deck.length}`
          )}
          className="relative flex min-h-[168px] flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-card-foreground"
          style={{
            transform: leaving ? LEAVING[leaving] : "none",
            opacity: leaving ? 0 : 1,
            transition: `transform ${CARD_LEAVE_MS}ms ease-out, opacity ${CARD_LEAVE_MS}ms ease-out`,
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[12.5px] text-muted-foreground">
            <span>{topic ? INTEREST_TITLES[topic][lang] : story.category}</span>
            <span>
              {cards.length + 1}/{deck.length}
            </span>
          </div>
          <h3 className="text-[15px] font-semibold leading-snug">
            {vi ? story.title_vi : story.title}
          </h3>
          <p className="text-[14px] leading-snug text-muted-foreground">
            {vi ? story.summary_vi : story.summary}
          </p>
        </article>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Button className="btn-soft" onClick={() => answer("hide")}>
          <X aria-hidden="true" />
          {t("Hide", "Ẩn")}
        </Button>
        <Button className="btn-link" onClick={() => answer("skip")}>
          {t("Skip", "Bỏ qua")}
        </Button>
        <Button className="btn-soft" onClick={() => answer("like")}>
          <Heart aria-hidden="true" />
          {t("Like", "Thích")}
        </Button>
      </div>
    </div>
  );
}
