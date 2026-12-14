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
import { LogoMark } from "./LogoMark";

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

export function timelineOfPath(pathname: string): TimelineId {
  if (pathname === "/papers" || pathname.startsWith("/papers/")) {
    return "papers";
  }
  if (pathname === "/models" || pathname.startsWith("/models/")) {
    return "models";
  }
  return "news";
}

export function TimelineMenu() {
  const lang = useLang();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [open, setOpen] = useState(false);
  const current = timelineOfPath(pathname.replace(/\/+$/, "") || "/");
  const entry =
    TIMELINE_LINKS.find((x) => x.id === current) ?? TIMELINE_LINKS[0];
  const chooseLabel = lang === "vi" ? "Chọn timeline" : "Choose timeline";
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`${entry[lang]}, ${chooseLabel.toLowerCase()}`}
        className="inline-flex h-11 min-w-0 shrink-0 items-center gap-2 rounded-full py-0 pr-2 pl-1.5 text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring min-[700px]:h-8 motion-reduce:transition-none"
      >
        <LogoMark />
        <span
          lang={lang}
          className="truncate text-[15px] font-semibold tracking-[-0.01em] max-[699px]:max-w-[7.5rem]"
        >
          <span className="min-[700px]:hidden">
            {entry.short[lang] || entry[lang]}
          </span>
          <span className="max-[699px]:hidden">{entry[lang]}</span>
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground"
        />
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className="w-[260px] max-w-[calc(100vw-1.5rem)] rounded-2xl border-0 bg-popover p-2 text-popover-foreground shadow-xl outline-none"
      >
        <PopoverTitle className="sr-only">{chooseLabel}</PopoverTitle>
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
  );
}
