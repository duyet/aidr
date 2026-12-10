import { createFileRoute } from "@tanstack/react-router";
import type { ReactElement } from "react";
import {
  CHANGELOG_DESCRIPTION,
  ChangelogPage,
} from "../components/changelog/ChangelogPage";
import { changelogFeedUrl } from "../lib/changelog/feed";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { localizedPageHead } from "../lib/seo";
import { SITE_URL } from "../lib/site";

const TITLE = {
  en: "Changelog | AI;DR",
  vi: "Nhật ký thay đổi | AI;DR",
};

/**
 * One timeline for every AI;DR surface. Search and filters are read from the
 * URL in the browser (no validateSearch), so the server renders one page per
 * language and the edge can cache it. /release keeps the long release notes.
 */
export const Route = createFileRoute("/changelog")({
  head: ({ match }) => {
    const lang = match.context.lang;
    const head = localizedPageHead({
      path: "/changelog",
      title: TITLE[lang],
      description: CHANGELOG_DESCRIPTION[lang],
      imageUrl: `${SITE_URL}/og-changelog-${lang}.jpg`,
      lang,
      route: headRouteInput(match),
    });
    return {
      ...head,
      links: [
        ...head.links,
        {
          rel: "alternate",
          type: "application/atom+xml",
          title: TITLE[lang],
          href: changelogFeedUrl(lang),
        },
      ],
    };
  },
  component: ChangelogRoute,
});

function ChangelogRoute(): ReactElement {
  return <ChangelogPage lang={useLang()} />;
}
