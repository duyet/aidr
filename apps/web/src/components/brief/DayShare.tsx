import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Share2 } from "lucide-react";
import { useState } from "react";
import { dayArchiveOgPath, dayArchivePath } from "../../lib/day-archive";
import { formatDayHeading } from "../../lib/lang";
import { absoluteSiteUrl } from "../../lib/locale-url";
import { dayShareText } from "../../lib/share-text";
import type { FeedItem, Lang } from "../../lib/types";
import { CopyTextButton } from "../CopyTextButton";

/** Everything to post about a day: its picture, its text and its link. */
export function DayShare({
  date,
  items,
  lang,
}: {
  date: string;
  items: FeedItem[];
  lang: Lang;
}) {
  const vi = lang === "vi";
  const [open, setOpen] = useState(false);
  const poster = dayArchiveOgPath(date, lang);
  const heading = formatDayHeading(date, lang);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="btn-soft max-[699px]:h-11">
        <Share2 aria-hidden />
        {vi ? "Chia sẻ" : "Share"}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-[260px] max-w-[calc(100vw-1.5rem)] rounded-2xl border-0 bg-popover p-2 text-popover-foreground shadow-xl outline-none"
      >
        <PopoverTitle className="sr-only">
          {vi ? "Chia sẻ ngày này" : "Share this day"}
        </PopoverTitle>
        <div className="flex flex-col gap-2">
          <a href={poster} target="_blank" rel="noopener">
            {open && (
              <img
                src={poster}
                width={1200}
                height={630}
                alt={
                  vi
                    ? `Top tin AI ngày ${heading}`
                    : `Top AI stories, ${heading}`
                }
                className="h-auto w-full rounded-[10px] bg-muted"
              />
            )}
          </a>
          <CopyTextButton
            text={dayShareText(date, items, lang)}
            label={vi ? "Chép AI;DR để đăng" : "Copy AI;DR for social"}
            lang={lang}
          />
          <CopyTextButton
            text={absoluteSiteUrl(dayArchivePath(date), lang)}
            label={vi ? "Chép liên kết" : "Copy link"}
            lang={lang}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
