import { hnDiscussionUrl, publisherHost } from "../../lib/publisher-host";
import type { BriefCard, BriefItem } from "../../lib/types";
import { type SourceLink, splitSources } from "../story-page/lib";

const X_HOSTS = new Set(["x.com", "twitter.com"]);

const host = (url: string | null) =>
  publisherHost(url)?.replace(/^mobile\./, "") ?? "";

/** Every source of a story once, publishers apart from accounts on X. */
export function briefSources(
  item: BriefItem | null,
  sources: BriefCard["sources"] = []
): { outlets: SourceLink[]; onX: SourceLink[] } {
  const hn = hnDiscussionUrl(item?.hn_url);
  const { main } = splitSources({
    url: item?.url ?? "",
    sources: [
      ...sources,
      ...(hn ? [{ kind: "discussion", author: null, url: hn }] : []),
    ].map((source) => ({
      // Discussions are listed like the rest, by site and not by who posted.
      kind: "source",
      author: hnDiscussionUrl(source.url) ? "Hacker News" : source.author,
      url: source.url,
      posted_at: null,
      quote: null,
    })),
  });
  const onX = (link: SourceLink) => X_HOSTS.has(host(link.href));
  return {
    outlets: main.filter((link) => !onX(link)),
    onX: main.filter(onX),
  };
}
