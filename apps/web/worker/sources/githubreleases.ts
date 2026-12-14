import { parseApiKeys, withApiKeys } from "../api-keys.js";
import { asArray, asRecord, asString, fetchSourceJson } from "./http.js";
import { clipFeedSummary } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const MINOR_RELEASE_TAG = /^(?:rust-)?v?\d+\.\d+\.0$/;

const REPO_RE = /^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/;

function releaseNotes(body: string): string | undefined {
  const text = body
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#*`>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? clipFeedSummary(text) : undefined;
}

export const githubReleasesAdapter: SourceAdapter = {
  type: "githubreleases",

  async fetchItems(config, sinceEpochSec, secrets) {
    const repo = asString(config.repo);
    if (!REPO_RE.test(repo)) {
      throw new Error("githubreleases: config.repo must be owner/name");
    }
    const project = asString(config.project) || repo.split("/")[1];
    const fetchReleases = (token?: string) =>
      fetchSourceJson(
        `https://api.github.com/repos/${repo}/releases?per_page=30`,
        "github releases",
        {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        }
      );
    const keys = parseApiKeys(secrets?.githubToken, "GITHUB_ALERT_TOKEN");
    const data =
      keys.length > 0
        ? await withApiKeys("github", keys, fetchReleases)
        : await fetchReleases();
    const sinceMs = sinceEpochSec * 1000;
    const items: FetchedItem[] = [];
    for (const entry of asArray(data)) {
      const release = asRecord(entry);
      const tag = asString(release.tag_name);
      const url = asString(release.html_url);
      const publishedAt = Date.parse(asString(release.published_at));
      if (release.draft === true || release.prerelease === true) continue;
      if (!MINOR_RELEASE_TAG.test(tag)) continue;
      if (!url.startsWith("https://github.com/")) continue;
      if (!Number.isFinite(publishedAt) || publishedAt < sinceMs) continue;
      items.push({
        externalId: `${repo}@${tag}`,
        url,
        title: `${project} ${tag}`,
        summary: releaseNotes(asString(release.body)),
        publishedAt,
        sources: [
          { kind: "source", url, postedAt: Math.floor(publishedAt / 1000) },
        ],
      });
    }
    return items;
  },
};
