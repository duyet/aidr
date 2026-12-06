import "@aidr/ui/styles.css";
import "../styles.css";

import ThemeProvider from "@aidr/ui/ThemeProvider";
import {
  createRootRoute,
  HeadContent,
  Outlet,
  redirect,
  Scripts,
  useNavigate,
} from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";
import { ClerkRootProvider } from "../components/ClerkRootProvider";
import { HeaderBar } from "../components/HeaderBar";
import { IconSprite } from "../components/IconSprite";
import { NewsFooter } from "../components/NewsFooter";
import { NotFoundPage } from "../components/NotFoundPage";
import { PageViewTracker } from "../components/PageViewTracker";
import { WebMcpTools } from "../components/WebMcpTools";
import { track } from "../lib/analytics/track";
import Analytics from "../lib/analytics/vendors";
import { splatOwnsDocumentTitle } from "../lib/html-title";
import { iosSmartBannerMeta } from "../lib/ios-app";
import { setClientLang } from "../lib/lang";
import { LangContext } from "../lib/lang-context";
import {
  InvalidLocaleRequestError,
  isLanguageNeutralSsrPath,
  isPrivateSsrPath,
  preserveRootLangFromMiddleware,
  validateRootSearch,
} from "../lib/locale-routing";
import {
  canonicalLocaleRedirect,
  hasLocaleQuery,
  neutralLocaleRedirect,
  withLang,
} from "../lib/locale-url";
import { loadRequestLocale } from "../lib/not-found-fn";
import {
  DEFAULT_PREFS,
  loadPrefs,
  type Prefs,
  PrefsContext,
  readerCssVars,
  readerDataAttrs,
  savePrefs,
} from "../lib/prefs";
import { getRouteSearch, unavailableRouteSearch } from "../lib/route-search";
import { routeRobotsMeta } from "../lib/seo";
import { SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "../lib/site";
import type { Lang } from "../lib/types";
import { VIEWPORT_META_CONTENT } from "../lib/viewport";

export const Route = createRootRoute({
  validateSearch: validateRootSearch,
  search: {
    // Neutral child routes expose removal metadata so the root rule does not
    // re-add a locale that the child already normalized away.
    middlewares: [
      ({ search, next }) => preserveRootLangFromMiddleware(search, next),
    ],
  },
  beforeLoad: async ({ location }) => {
    const resolution = await loadRequestLocale(location.searchStr);
    if (!resolution.ok) throw new InvalidLocaleRequestError(resolution);

    const neutral = isLanguageNeutralSsrPath(location.pathname);
    const privateRoute = isPrivateSsrPath(
      location.pathname,
      location.searchStr
    );
    if (neutral && !privateRoute) {
      if (hasLocaleQuery(location.searchStr)) {
        const href = neutralLocaleRedirect(
          location.pathname,
          location.searchStr,
          location.hash
        );
        if (href) {
          if (resolution.explicit) setClientLang(resolution.lang);
          throw redirect({ href, statusCode: 307 });
        }
      }
      // The privacy policy has a full Vietnamese text, so its document
      // language follows the request. Other neutral pages stay English.
      return {
        lang: "en" as const,
        navigationLang: resolution.lang,
        documentLang:
          location.pathname.replace(/\/+$/, "") === "/privacy"
            ? resolution.lang
            : undefined,
      };
    }

    if (resolution.legacy) {
      const href = canonicalLocaleRedirect(
        location.pathname,
        location.searchStr,
        location.hash,
        resolution.lang
      );
      if (href) throw redirect({ href, statusCode: 307 });
    }
    return {
      lang: neutral ? ("en" as const) : resolution.lang,
      navigationLang: resolution.lang,
      documentLang: undefined,
    };
  },
  head: ({ matches }) => {
    const notFoundOwnsTitle = splatOwnsDocumentTitle(
      matches.map((m) => ({
        id: (m as { id?: string }).id,
        routeId: (m as { routeId?: string }).routeId,
      }))
    );
    const activeMatch = matches[matches.length - 1];
    const search = (() => {
      try {
        return getRouteSearch();
      } catch {
        return unavailableRouteSearch();
      }
    })();
    const routeStatus =
      activeMatch?.status === "notFound"
        ? 404
        : activeMatch?.status === "error"
          ? 500
          : undefined;
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: VIEWPORT_META_CONTENT },
        routeRobotsMeta({
          pathname: activeMatch?.pathname ?? "/",
          search,
          status: routeStatus,
        }),
        // Catch-all owns head() + Worker 404 rewrite. Emitting SITE_TITLE
        // here would win over the splat's localized title.
        ...(notFoundOwnsTitle ? [] : [{ title: SITE_TITLE }]),
        {
          name: "description",
          content: SITE_DESCRIPTION,
        },
        // Safari on iPhone shows the App Store install banner on every page.
        ...iosSmartBannerMeta(),
      ],
      links: [
        // Icon order matters: browsers and crawlers take the last valid
        // `rel="icon"`, so the SVG goes last and stays the modern default
        // while the rasters cover engines that skip SVG. Yandex Webmaster
        // wants "SVG or 120x120" and we ship both.
        { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48" },
        {
          rel: "icon",
          href: "/favicon-120x120.png",
          type: "image/png",
          sizes: "120x120",
        },
        {
          rel: "icon",
          href: "/favicon.svg",
          type: "image/svg+xml",
          sizes: "any",
        },
        {
          rel: "apple-touch-icon",
          href: "/apple-touch-icon.png",
          sizes: "180x180",
        },
        {
          rel: "sitemap",
          type: "application/xml",
          href: `${SITE_URL}/sitemap.xml`,
        },
        // NOTE: no font preload here, on purpose — see the measurement in
        // src/fonts.css. Under `font-display: optional` the browser only uses
        // a face that is ready inside a ~100 ms block period, and a 1.6 Mbps
        // link cannot deliver 28 KB in 100 ms. The preload therefore can
        // never win the race, and while it competes for the pipe it costs
        // the render-blocking stylesheet: measured cold, preloading both
        // body subsets moved the LCP element render delay from 1,016 ms
        // (no preload) to 1,332 ms — a 316 ms regression in exchange for
        // bytes that would have been discarded.
        // One origin, under Lighthouse's four-origin advice.
        {
          rel: "preconnect",
          href: "https://j.duyet.net",
          crossOrigin: "anonymous",
        },
      ],
    };
  },
  notFoundComponent: NotFoundPage,
  component: RootComponent,
});

export function resolveReaderVars(
  prefs: Prefs,
  urlFontSize: number | null
): CSSProperties {
  return {
    ...readerCssVars(prefs),
    ...(urlFontSize !== null
      ? { "--reader-font-size": String(urlFontSize) }
      : {}),
  } as CSSProperties;
}

function RootComponent() {
  const routeContext = Route.useRouteContext();
  const [lang, setLang] = useState<Lang>(routeContext.lang);
  const navigationLang = routeContext.navigationLang ?? routeContext.lang;
  const documentLang = routeContext.documentLang ?? lang;
  const navigate = useNavigate();

  useEffect(() => {
    setLang(routeContext.lang);
  }, [routeContext.lang]);

  const handleLangChange = (next: Lang) => {
    setClientLang(next);
    setLang(next);
    track("lang_change", { lang: next });
    if (typeof window !== "undefined") {
      const current = new URL(window.location.href);
      const href = withLang(
        `${current.pathname}${current.search}${current.hash}`,
        next
      );
      // Same entry in another language: keep its history state, which can
      // carry a subscribe link (url-privacy.ts).
      void navigate({ href, replace: true, state: true });
    }
  };

  // Render defaults on the server / first client paint to avoid a hydration
  // mismatch, then apply anything persisted in localStorage once mounted.
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const prefsLoadedRef = useRef(false);

  // `?font=serif|sans` and `?fs=0.85..1.25` override the reader font
  // face / text size for this visit, so a shared link can show the page in
  // the sharer's style: https://aidr.today/<story>?lang=vi&font=serif&fs=1.15.
  // They never write to storage; the prefs panel still holds the reader's
  // own choice.
  const [urlFont, setUrlFont] = useState<Prefs["font"] | null>(null);
  const [urlFontSize, setUrlFontSize] = useState<number | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("font");
    if (raw === "serif" || raw === "sans") setUrlFont(raw);
    const fsRaw = params.get("fs");
    if (fsRaw !== null) {
      const n = Number(fsRaw);
      if (Number.isFinite(n)) {
        setUrlFontSize(Math.min(1.25, Math.max(0.85, n)));
      }
    }
  }, []);

  useEffect(() => {
    setPrefsState(loadPrefs());
    prefsLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    savePrefs(prefs);
  }, [prefs]);

  const setPrefs = (update: Partial<Prefs>) =>
    setPrefsState((p) => ({ ...p, ...update }));

  const readerVars = resolveReaderVars(prefs, urlFontSize);

  return (
    <html lang={documentLang} suppressHydrationWarning>
      <head>
        {/* The Worker puts the URL privacy boot script ahead of this head
            (ssr-head.ts), before any vendor script can read the URL. */}
        <HeadContent />
      </head>
      <body>
        <IconSprite />
        <LangContext.Provider value={navigationLang}>
          <PrefsContext.Provider value={{ prefs, setPrefs }}>
            <ThemeProvider>
              <ClerkRootProvider>
                <div
                  className="app-shell relative flex min-h-screen flex-col justify-between overflow-x-clip bg-background text-foreground selection:bg-foreground selection:text-background"
                  {...readerDataAttrs(prefs)}
                  suppressHydrationWarning
                >
                  {/* Amber brand accent + compact reader typography are scoped
                      to .news-content (HeaderBar + main). The reader background
                      swatch is on .app-shell so it paints the whole page. */}
                  <div
                    className="news-content relative z-10 flex flex-grow flex-col"
                    style={readerVars}
                    data-reader-font={urlFont ?? prefs.font}
                  >
                    <HeaderBar lang={lang} onLangChange={handleLangChange} />

                    <main className="mx-auto flex w-full max-w-[1080px] flex-grow flex-col px-4 pb-16 sm:px-6 lg:px-8">
                      <Outlet />
                    </main>
                  </div>

                  <NewsFooter />
                </div>
              </ClerkRootProvider>
            </ThemeProvider>
          </PrefsContext.Provider>
        </LangContext.Provider>
        <Analytics />
        <PageViewTracker />
        {/* Client-side only: registers the read-only WebMCP tools in an
            effect, and is a no-op without the Cloudflare bridge. Nothing
            WebMCP-related is server-rendered. */}
        <WebMcpTools />
        <Scripts />
      </body>
    </html>
  );
}
