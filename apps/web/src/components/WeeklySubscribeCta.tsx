import { ArrowRight, MailOpen, Rss } from "lucide-react";
import { withLang } from "../lib/locale-url";
import type { Lang } from "../lib/types";

export const WEEKLY_SUBSCRIBE_PATH = "/subscribe?tab=email&freq=weekly";
const RSS_SUBSCRIBE_PATH = "/subscribe?tab=rss";

export function weeklySubscribeHref(lang: Lang): string {
  return withLang(WEEKLY_SUBSCRIBE_PATH, lang);
}

export function WeeklySubscribeBlock({ lang }: { lang: Lang }) {
  const vi = lang === "vi";
  return (
    <div className="group flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-4">
        <span
          aria-hidden
          className="relative grid size-10 shrink-0 place-items-center rounded-sm bg-foreground text-background transition-transform duration-300 ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none"
        >
          <MailOpen className="size-5" strokeWidth={1.75} />
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-signal" />
        </span>
        <div className="min-w-0">
          <p className="font-serif text-lg font-semibold leading-snug">
            {vi
              ? "Nhận AI;DR Tuần Này vào sáng thứ Hai"
              : "Get AI;DR Weekly every Monday"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {vi
              ? "Một email mỗi tuần với những tin AI đáng đọc nhất. Miễn phí, hủy bất cứ lúc nào."
              : "One email each week with the AI stories that mattered. Free, unsubscribe anytime."}
          </p>
          <a
            href={withLang(RSS_SUBSCRIBE_PATH, lang)}
            className="mt-1 inline-flex items-center gap-1.5 text-sm text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
          >
            <Rss className="size-3.5" aria-hidden />
            {vi ? "Theo dõi qua RSS" : "Prefer RSS? Follow the feed"}
          </a>
        </div>
      </div>
      <a
        href={weeklySubscribeHref(lang)}
        className="btn-primary shrink-0 max-[699px]:h-11"
      >
        {vi ? "Đăng ký bản tin tuần" : "Subscribe to the weekly email"}
        <ArrowRight
          aria-hidden
          className="transition-transform duration-300 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none"
        />
      </a>
    </div>
  );
}

export function WeeklySubscribeCta({ lang }: { lang: Lang }) {
  const vi = lang === "vi";
  return (
    <aside
      aria-label={vi ? "Đăng ký bản tin tuần" : "Subscribe to the weekly email"}
      className="my-8 rounded-[10px] bg-muted p-4"
    >
      <WeeklySubscribeBlock lang={lang} />
    </aside>
  );
}

/**
 * The compact sign-up on the Weeks page. The wrapper's `data-x-slot` is the
 * hook an experiment mounts on; keep it.
 */
export function WeeklySignupPanel({ lang }: { lang: Lang }) {
  const vi = lang === "vi";
  return (
    <aside
      data-x-slot="weekly-signup"
      aria-label={vi ? "Đăng ký bản tin tuần" : "Subscribe to the weekly email"}
      className="mt-6 flex items-center justify-between gap-3 rounded-2xl bg-muted p-4"
    >
      <div className="min-w-0">
        <p className="text-[calc(16px*var(--reader-font-size,1))] leading-[1.3] font-semibold text-foreground">
          {vi ? "Nhận vào mỗi thứ Hai" : "Get it every Monday"}
        </p>
        <p className="text-[calc(13px*var(--reader-font-size,1))] leading-[1.5] text-muted-foreground">
          {vi ? "Một email miễn phí mỗi tuần" : "One free email a week"}
        </p>
      </div>
      <a
        href={weeklySubscribeHref(lang)}
        className="btn-primary shrink-0 max-[699px]:h-11"
      >
        {vi ? "Đăng ký" : "Subscribe"}
      </a>
    </aside>
  );
}
