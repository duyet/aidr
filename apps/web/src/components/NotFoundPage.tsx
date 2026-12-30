import { Link, useLocation } from "@tanstack/react-router";
import { useLang } from "../lib/lang-context";
import { isLanguageNeutralSsrPath } from "../lib/locale-routing";
import { notFoundCopy } from "../lib/not-found";
import { notFoundHelp } from "../lib/not-found-suggestions";
import type { Lang } from "../lib/types";

/** Files, API and one-language pages take no lang; the rest keep the reader's. */
function pageHref(path: string, lang: Lang): string {
  return path.includes(".") ||
    path.startsWith("/api/") ||
    isLanguageNeutralSsrPath(path)
    ? path
    : `${path}?lang=${lang}`;
}

export function NotFoundPage() {
  const lang = useLang();
  const copy = notFoundCopy(lang);
  const path = useLocation({ select: (location) => location.pathname });
  const help = notFoundHelp(path, lang);

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-6">
      <div className="w-full max-w-[420px] text-center">
        <h1 className="text-[56px] font-medium leading-none tracking-[-0.04em] tabular-nums text-foreground">
          {copy.heading}
        </h1>
        <p className="mt-3 text-[15px] text-muted-foreground">{copy.body}</p>
        {help.likely ? (
          <p className="mt-2 text-[14px] text-foreground">{help.likely}</p>
        ) : null}
        {help.meant ? (
          <p className="mt-2 text-[14px] text-foreground">
            {copy.didYouMean}{" "}
            <a
              href={pageHref(help.meant.path, lang)}
              className="font-medium underline underline-offset-2"
            >
              {help.meant.path}
            </a>
            ?
          </p>
        ) : null}
        <Link to="/" search={{ lang }} className="btn-soft mt-6 max-sm:h-11">
          {copy.home}
        </Link>
        <nav aria-label={copy.suggestions} className="mt-8 text-left">
          <h2 className="text-[13px] font-medium text-muted-foreground">
            {copy.suggestions}
          </h2>
          <ul className="mt-2 divide-y divide-border text-[14px]">
            {help.pages.map((page) => (
              <li key={page.path} className="flex justify-between gap-4 py-1.5">
                <a
                  href={pageHref(page.path, lang)}
                  className="font-medium text-foreground hover:underline"
                >
                  {page.path}
                </a>
                <span className="text-right text-muted-foreground">
                  {page[lang]}
                </span>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
