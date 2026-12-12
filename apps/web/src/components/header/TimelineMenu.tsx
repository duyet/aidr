import { Link, useRouterState } from "@tanstack/react-router";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { track } from "../../lib/analytics/track";
import type { TimelineId } from "../../lib/interests";
import { useLang } from "../../lib/lang-context";
import type { Lang } from "../../lib/types";
import { ROW_CLASS } from "./LinkRow";

const TIMELINE_LINKS = [
  {
    id: "news",
    href: "/",
    en: "AI;DR",
    vi: "AI;DR",
    short: { en: "", vi: "" },
  },
  {
    id: "papers",
    href: "/papers",
    en: "Paper of the day",
    vi: "Paper trong ngày",
    short: { en: "Papers", vi: "Paper" },
  },
  {
    id: "models",
    href: "/models",
    en: "Model releases",
    vi: "Bản phát hành model",
    short: { en: "Models", vi: "Model" },
  },
] as const satisfies readonly {
  id: TimelineId;
  href: "/" | "/papers" | "/models";
  en: string;
  vi: string;
  short: Record<Lang, string>;
}[];

/** The web timeline is the page: /papers and /models are their own timelines. */
export function timelineOfPath(pathname: string): TimelineId {
  if (pathname === "/papers" || pathname.startsWith("/papers/")) {
    return "papers";
  }
  if (pathname === "/models" || pathname.startsWith("/models/")) {
    return "models";
  }
  return "news";
}

/**
 * Sits beside the brand link. The logo still goes home. The chevron opens a
 * small panel of links to the three timelines, so the menu works as a plain
 * disclosure: no menu role, Tab walks the links, Escape closes it.
 */
export function TimelineMenu({ showMode }: { showMode?: boolean }) {
  const lang = useLang();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const current = timelineOfPath(pathname.replace(/\/+$/, "") || "/");
  const mode = TIMELINE_LINKS.find((t) => t.id === current)?.short[lang];
  return (
    <>
      {showMode && mode ? (
        <span
          aria-hidden
          className="-ml-1 shrink-0 text-[15px] font-medium text-muted-foreground"
        >
          · {mode}
        </span>
      ) : null}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={lang === "vi" ? "Chọn timeline" : "Choose timeline"}
          className="-ml-1 inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground min-[700px]:h-8 motion-reduce:transition-none [&_svg]:size-4"
        >
          <ChevronDown aria-hidden />
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          className="w-[260px] max-w-[calc(100vw-1.5rem)] rounded-2xl border-0 bg-popover p-2 text-popover-foreground shadow-xl outline-none"
        >
          <PopoverTitle className="sr-only">
            {lang === "vi" ? "Chọn timeline" : "Choose timeline"}
          </PopoverTitle>
          <div className="flex flex-col gap-0.5">
            {TIMELINE_LINKS.map((t) => (
              <Link
                key={t.id}
                to={t.href}
                search={{ lang }}
                aria-current={t.id === current ? "page" : undefined}
                onClick={() => {
                  track("nav_click", {
                    to: t.href,
                    placement: "timeline_menu",
                  });
                  setOpen(false);
                }}
                className={ROW_CLASS}
              >
                <span lang={lang} className="min-w-0 flex-1">
                  {t[lang]}
                </span>
                {t.id === current ? <Check aria-hidden /> : null}
              </Link>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
