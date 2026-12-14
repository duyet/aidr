/**
 * Paper thumbnails: where a paper's picture comes from, which sources the
 * proxy may fetch, and the URL clients load. The ingest dossier step picks the
 * source (worker/papers/thumbnail.ts) and stores it on `papers`; the API hands
 * out only the proxy URL, so a reader's browser never calls arxiv.org.
 */
import { topicColor } from "./topic-color";

/** Best first: the paper's own figure, the Hugging Face card, the repo's card. */
export const THUMB_SOURCES = ["figure", "hf", "repo"] as const;
export type ThumbSource = (typeof THUMB_SOURCES)[number];

export interface PaperThumb {
  url: string;
  source: ThumbSource;
}

/** The place of a source in the fallback order; lower wins. */
export function thumbRank(source: ThumbSource): number {
  return THUMB_SOURCES.indexOf(source);
}

export function isThumbSource(value: unknown): value is ThumbSource {
  return THUMB_SOURCES.includes(value as ThumbSource);
}

const PAPER_ID = /^\d{4}\.\d{4,5}$/;
const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/;

/** Hugging Face's social card of a paper. It answers 404 for a paper it has no page for. */
export function hfThumbUrl(arxivId: string): string {
  return `https://cdn-thumbnails.huggingface.co/social-thumbnails/papers/${arxivId}.png`;
}

/** GitHub's social preview of a repo, drawn on demand for any public repo. */
export function repoThumbUrl(repo: string): string | null {
  return GITHUB_REPO.test(repo)
    ? `https://opengraph.githubassets.com/1/${repo}`
    : null;
}

/**
 * The only addresses the proxy fetches: an image under an arXiv HTML page, a
 * Hugging Face paper card and a GitHub social preview. A stored value that
 * names anything else is ignored, so a bad row cannot make the Worker fetch it.
 */
export function isThumbSourceUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port)
    return false;
  if (url.search || url.hash) return false;
  switch (url.hostname) {
    case "arxiv.org":
      return /^\/html\/\d{4}\.\d{4,5}v\d+\/./.test(url.pathname);
    case "cdn-thumbnails.huggingface.co":
      return /^\/social-thumbnails\/papers\/\d{4}\.\d{4,5}\.png$/.test(
        url.pathname
      );
    case "opengraph.githubassets.com":
      return /^\/1\/[\w.-]+\/[\w.-]+$/.test(url.pathname);
    default:
      return false;
  }
}

/** FNV-1a, 32 bit, in hex: a short version tag for the proxy URL. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * What the API calls `thumbnail_url`: the proxy path of a stored source, or
 * null when the paper has none or the stored value is not one the proxy
 * fetches. `v` changes when the source does, so a better picture replaces the
 * one the edge and the apps cached.
 */
export function paperThumbPath(
  paperId: string | null | undefined,
  source: string | null | undefined
): string | null {
  if (!paperId || !PAPER_ID.test(paperId) || !isThumbSourceUrl(source))
    return null;
  return `/api/paper-thumb/${paperId}?v=${shortHash(source as string)}`;
}

/** The letters on the tile that stands in for a missing picture: up to two initials of the title. */
export function paperInitials(title: string): string {
  const words = title
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/[\s-]+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  const first = words.slice(0, 2).map((w) => [...w][0]);
  return first.length === 0 ? "?" : first.join("").toUpperCase();
}

/** The tile's color: the paper's id hashed onto the topic palette, so it never changes. */
export function paperTileColor(paperId: string | null | undefined) {
  return topicColor(paperId ?? "paper");
}
