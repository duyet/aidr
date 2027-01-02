import { createFileRoute } from "@tanstack/react-router";
import { ChangelogPage } from "../components/changelog/ChangelogPage";
import { CHANGELOG_FEED_URL } from "../lib/changelog/feed-path";
import { CHANGELOG_DESCRIPTION } from "../lib/changelog/taxonomy";
import { headRouteInput } from "../lib/head-route";
import { pageHead } from "../lib/seo";
import { SITE_URL } from "../lib/site";

const TITLE = "Changelog | AI;DR";

export const Route = createFileRoute("/changelog")({
  head: ({ match }) => {
    const head = pageHead({
      path: "/changelog?lang=en",
      title: "AI;DR changelog: website, ranking, API and app updates",
      description: CHANGELOG_DESCRIPTION,
      imageUrl: `${SITE_URL}/og-changelog-en.jpg`,
      lang: "en",
      route: headRouteInput(match),
    });
    return {
      ...head,
      links: [
        ...head.links,
        {
          rel: "alternate",
          type: "application/atom+xml",
          title: TITLE,
          href: CHANGELOG_FEED_URL,
        },
      ],
    };
  },
  component: ChangelogPage,
});
