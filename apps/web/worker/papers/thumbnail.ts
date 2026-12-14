/**
 * Paper thumbnails (ALGORITHM.md §10e "Paper thumbnails"): the picture a paper
 * wears on /papers and in the apps. Cheapest and best first:
 *   1. the paper's first real figure, read from the arXiv HTML page the
 *      dossier already fetches, so it costs no request;
 *   2. Hugging Face's social card, one HEAD request, only for a paper that has
 *      a Hugging Face page;
 *   3. the social preview of the paper's code repo, no request.
 * With none of them the clients draw a tile from the title's initials.
 */
import {
  hfThumbUrl,
  isThumbSourceUrl,
  type PaperThumb,
  repoThumbUrl,
} from "../../src/lib/paper-thumb.js";
import { fetchWithSafeRedirects } from "../enrich.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";
import type { SubrequestBudget } from "./read-source.js";

/** A figure image smaller than this on its shorter side is a logo or an icon. */
export const FIGURE_MIN_SIDE = 100;
/** A figure wider than this against its height is a banner, not a diagram. */
export const FIGURE_MAX_ASPECT = 4;
const HEAD_TIMEOUT_MS = 8_000;

const IMAGE_EXT = /\.(?:png|jpe?g|webp|gif)$/i;
/** A path part that names a logo, icon or badge. */
const MARK_NAME =
  /(?:^|[^a-z])(?:logos?|icons?|badge|avatar|favicon|emblem)(?:[^a-z]|$)/i;

function attr(tag: string, name: string): string {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(
    tag
  );
  return (m?.[1] ?? m?.[2] ?? "").trim();
}

/** The position of the last `<figure` of class ltx_figure that is still open before `index`. */
function insideCaptionedFigure(html: string, index: number): boolean {
  const open = html.lastIndexOf("<figure", index);
  if (open < 0 || html.lastIndexOf("</figure>", index) > open) return false;
  const tag = html.slice(open, html.indexOf(">", open) + 1);
  return /\bltx_figure\b/.test(attr(tag, "class"));
}

/**
 * The first real figure of an arXiv HTML page (LaTeXML), as an absolute URL,
 * or null. Only the paper's own `<article>` is read, so the site's chrome and
 * its funder logos never count. An image is a figure when it has a file
 * behind it, is not a logo, icon or banner by its name or size, and either is
 * large enough by LaTeXML's width and height or, when LaTeXML could not
 * measure it (it writes 1 by 1), sits in a captioned figure.
 */
export function firstArxivFigure(html: string, pageUrl: string): string | null {
  const start = html.search(/<article\b[^>]*\bltx_document\b/);
  if (start < 0) return null;
  const end = html.indexOf("</article>", start);
  const article = html.slice(start, end < 0 ? html.length : end);
  for (const match of article.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const src = attr(tag, "src");
    const classes = attr(tag, "class");
    if (!src || /^data:/i.test(src) || /\bltx_missing/.test(classes)) continue;
    let url: URL;
    try {
      url = new URL(src, pageUrl);
    } catch {
      continue;
    }
    if (
      !IMAGE_EXT.test(url.pathname) ||
      MARK_NAME.test(url.pathname.split("/").slice(3).join("/"))
    )
      continue;
    const w = Number(attr(tag, "width"));
    const h = Number(attr(tag, "height"));
    if (w > 1 && h > 1) {
      if (Math.min(w, h) < FIGURE_MIN_SIDE) continue;
      if (Math.max(w, h) / Math.min(w, h) > FIGURE_MAX_ASPECT) continue;
    } else if (!insideCaptionedFigure(article, match.index ?? 0)) continue;
    if (isThumbSourceUrl(url.href)) return url.href;
  }
  return null;
}

/** One HEAD request of the paper's Hugging Face card. A missing paper answers 404. */
export async function hfThumbExists(
  arxivId: string,
  budget: SubrequestBudget
): Promise<boolean> {
  if (!budget.take()) return false;
  try {
    const res = await fetchWithSafeRedirects(hfThumbUrl(arxivId), {
      method: "HEAD",
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
      headers: { "User-Agent": SOURCE_USER_AGENT },
    });
    return (
      res.ok && (res.headers.get("content-type") ?? "").startsWith("image/")
    );
  } catch {
    return false;
  }
}

export interface ThumbInputs {
  arxivId: string | null;
  /** The paper's figure from its arXiv HTML page, when that was read. */
  figure: string | null;
  /** The paper has a Hugging Face page, so its social card may exist. */
  onHf: boolean;
  /** owner/name of the paper's code repo. */
  repo: string | null;
  /** Looks for the Hugging Face card; called only when no figure was found. */
  probeHf: () => Promise<boolean>;
}

/** The fallback order: figure, Hugging Face card, repo card, nothing. */
export async function pickThumbnail(
  input: ThumbInputs
): Promise<PaperThumb | null> {
  if (input.figure) return { url: input.figure, source: "figure" };
  if (input.onHf && input.arxivId && (await input.probeHf()))
    return { url: hfThumbUrl(input.arxivId), source: "hf" };
  const repo = input.repo ? repoThumbUrl(input.repo) : null;
  return repo ? { url: repo, source: "repo" } : null;
}

// ---- D1 ------------------------------------------------------------------

const rank = (column: string) =>
  `CASE ${column} WHEN 'figure' THEN 0 WHEN 'hf' THEN 1 WHEN 'repo' THEN 2 END`;

/**
 * Stores a thumbnail unless the paper already has a better one: a later sweep
 * that was rate limited or out of budget finds only a card, and must not
 * replace a figure with it. The same source may replace itself (a new arXiv
 * version moves the figure).
 */
export const SET_THUMBNAIL_SQL = `UPDATE papers SET thumbnail_url = ?, thumbnail_source = ?, thumbnail_at = ?
WHERE paper_id = ?
  AND (thumbnail_source IS NULL OR ${rank("?")} <= ${rank("thumbnail_source")})`;

/** Records that a sweep looked and found nothing, so the catch-up step spaces its retries. */
export const NO_THUMBNAIL_SQL =
  "UPDATE papers SET thumbnail_at = ? WHERE paper_id = ?";

export async function saveThumbnail(
  db: D1Database,
  paperId: string,
  thumb: PaperThumb | null,
  nowSec: number
): Promise<boolean> {
  const res = thumb
    ? await db
        .prepare(SET_THUMBNAIL_SQL)
        .bind(thumb.url, thumb.source, nowSec, paperId, thumb.source)
        .run()
    : await db.prepare(NO_THUMBNAIL_SQL).bind(nowSec, paperId).run();
  return (res.meta?.changes ?? 0) > 0;
}
