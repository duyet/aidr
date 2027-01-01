import { Button } from "@ui-sdk/react/button";
import { useContext, useState } from "react";
import { INTEREST_TITLES, type InterestId } from "../../lib/interests";
import { usePrefs } from "../../lib/prefs";
import { type Reason, type TasteItem, tasteDay, tierOf } from "../../lib/taste";
import { noteSignal, TasteReasons, useTaste } from "../../lib/taste-store";
import type { Lang } from "../../lib/types";

/** A tag key is lower case; the story's own tags give the name back its capitals. */
function keyName(key: string, lang: Lang, tags: readonly string[]): string {
  const name = key.slice(2);
  return key.startsWith("t:")
    ? (INTEREST_TITLES[name as InterestId]?.[lang] ?? name)
    : (tags.find((tag) => tag.toLowerCase() === name) ?? name);
}

export function reasonText(
  reason: Reason,
  lang: Lang,
  tags: readonly string[] = []
): string {
  const vi = lang === "vi";
  switch (reason.kind) {
    case "top":
      return vi
        ? "Tin đầu hôm nay. Ai cũng thấy ở vị trí này."
        : "A top story today. Everyone sees it here.";
    case "picked": {
      const topic = INTEREST_TITLES[reason.topic][lang];
      return vi ? `Bạn theo dõi ${topic}.` : `You follow ${topic}.`;
    }
    case "learned": {
      const name = keyName(reason.key, lang, tags);
      if (reason.tier === "more") {
        return vi
          ? `Bạn hay mở tin về ${name}.`
          : `You've opened stories on ${name}.`;
      }
      return vi
        ? `Xếp thấp hơn vì bạn muốn bớt tin về ${name}.`
        : `Lower down because you asked for less on ${name}.`;
    }
    case "explore":
      return vi
        ? "Ngoài chủ đề của bạn, để bạn không bỏ lỡ phần còn lại."
        : "From outside your topics, so you don't miss the rest.";
    case "rank":
      return vi ? "Theo thứ tự hôm nay." : "In today's order.";
  }
}

type Said = "less" | "hidden" | null;

export function TasteBar({ item, lang }: { item: TasteItem; lang: Lang }) {
  const taste = useTaste();
  const { prefs } = usePrefs();
  const placed = useContext(TasteReasons).get(item.id);
  const [said, setSaid] = useState<Said>(null);
  const t = (en: string, vi: string) => (lang === "vi" ? vi : en);

  const learned = tierOf(item, prefs, taste, tasteDay(Date.now())).reason;
  const reason = placed ?? (learned.kind === "rank" ? null : learned);

  return (
    <div className="ph-no-capture not-typeset flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
      <p className="min-w-0 flex-1 basis-48" aria-live="polite">
        {said === "less"
          ? t(
              "Got it. You'll see fewer stories like this.",
              "Đã ghi nhận. Bạn sẽ thấy ít tin kiểu này hơn."
            )
          : said === "hidden"
            ? t("Hidden from your feed.", "Đã ẩn khỏi bảng tin của bạn.")
            : reason && reasonText(reason, lang, item.tags)}
      </p>
      {said === "hidden" ? (
        <Button
          className="btn-soft"
          onClick={() => {
            noteSignal(item, "unhide");
            setSaid(null);
          }}
        >
          {t("Undo", "Hoàn tác")}
        </Button>
      ) : (
        <>
          <Button
            className="btn-soft"
            disabled={said === "less"}
            onClick={() => {
              noteSignal(item, "less");
              setSaid("less");
            }}
          >
            {t("Show less like this", "Bớt tin kiểu này")}
          </Button>
          <Button
            className="btn-soft"
            onClick={() => {
              noteSignal(item, "hide");
              setSaid("hidden");
            }}
          >
            {t("Hide", "Ẩn tin này")}
          </Button>
        </>
      )}
    </div>
  );
}
