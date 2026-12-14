import { ThumbsDown, ThumbsUp } from "lucide-react";
import { type ReactElement, useEffect, useState } from "react";
import { track } from "../../lib/analytics/track";
import type { SummaryLength } from "../../lib/summary-length";
import type { FeedItem, Lang } from "../../lib/types";
import { ReportSheet } from "./ReportSheet";

const COPY = {
  en: {
    useful: "Useful?",
    yes: "Useful",
    no: "Not useful",
    report: "Report a problem",
    thanks: "Thanks",
  },
  vi: {
    useful: "Hữu ích?",
    yes: "Hữu ích",
    no: "Chưa hữu ích",
    report: "Báo lỗi",
    thanks: "Cảm ơn bạn",
  },
} as const;

const BUTTON =
  "inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

export function SummaryRating({
  item,
  lang,
  length,
  openReport = false,
}: {
  item: Pick<FeedItem, "id" | "image_url" | "summary_lengths_v">;
  lang: Lang;
  length: SummaryLength;
  openReport?: boolean;
}): ReactElement {
  const copy = COPY[lang];
  const [voted, setVoted] = useState(false);
  const [sheet, setSheet] = useState(openReport);
  useEffect(() => {
    if (openReport) setSheet(true);
  }, [openReport]);
  const version = item.summary_lengths_v;

  const vote = (dir: "up" | "down") => {
    setVoted(true);
    track("summary_rate", {
      item_id: item.id,
      len: length,
      vote: dir,
      ...(version != null && { v: version }),
    });
    if (dir === "down") setSheet(true);
  };

  return (
    <div className="not-typeset flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {voted ? (
        <span role="status">{copy.thanks}</span>
      ) : (
        <span className="inline-flex items-center gap-1">
          {copy.useful}
          <button
            type="button"
            aria-label={copy.yes}
            onClick={() => vote("up")}
            className={BUTTON}
          >
            <ThumbsUp className="size-[15px]" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={copy.no}
            onClick={() => vote("down")}
            className={BUTTON}
          >
            <ThumbsDown className="size-[15px]" aria-hidden />
          </button>
        </span>
      )}
      <button
        type="button"
        onClick={() => setSheet(true)}
        className="underline underline-offset-2 hover:text-foreground"
      >
        {copy.report}
      </button>
      {sheet && (
        <ReportSheet
          lang={lang}
          story={{
            id: item.id,
            hasPicture: Boolean(item.image_url),
            length,
            ...(version != null && { promptVersion: version }),
          }}
          initialTarget="summary"
          onClose={() => setSheet(false)}
        />
      )}
    </div>
  );
}
