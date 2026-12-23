/**
 * Parsers of the public sources a paper dossier reads (DESIGN.md §6). Pure:
 * text in, facts out, no fetch and no clock, so they run on saved responses.
 * A parser returns null when the body holds nothing usable, which is what
 * `readSource` calls "empty" and answers with its Firecrawl fallback.
 */
import { normalizeArxivId } from "../../src/lib/paper.js";
import type {
  SourceFacts,
  TechniqueRef,
  VideoFile,
} from "../../src/lib/paper-source.js";
import { asArray, asRecord, asString } from "../sources/http.js";

type Facts<K extends SourceFacts["kind"]> = Extract<SourceFacts, { kind: K }>;

export const README_MAX = 8_000;
export const MODEL_CARD_MAX = 4_000;
export const THREAD_MAX = 6_000;

const num = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0;
const strings = (v: unknown): string[] =>
  asArray(v)
    .map(asString)
    .filter((s) => s !== "");
const orNull = (s: string): string | null => (s === "" ? null : s);

function cut(text: string, max: number): string {
  return text.length <= max ? text : text.slice(0, max).trimEnd();
}

/** "owner/name" of a github.com URL (a repo page, a blob or a tree), else null. */
export function githubRepoFromUrl(raw: unknown): string | null {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+)\/([\w.-]+)/i.exec(
    asString(raw)
  );
  if (!m) return null;
  const name = m[2].replace(/\.git$/i, "");
  return name ? `${m[1]}/${name}` : null;
}

/** Ids of the X posts a text links, in order of appearance, no duplicates. */
export function xStatusIds(text: string): string[] {
  const ids = new Set<string>();
  for (const m of text.matchAll(
    /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/\w+\/status\/(\d{8,25})/gi
  ))
    ids.add(m[1]);
  return [...ids];
}

/** https://huggingface.co/owner/name, or an owner/name id, as owner/name. */
function modelRepo(raw: unknown): string | null {
  const s = asString(raw);
  const m = /^(?:https?:\/\/huggingface\.co\/)?([\w.-]+\/[\w.-]+)\/?$/.exec(s);
  return m ? m[1] : null;
}

/** GET huggingface.co/api/papers/{arxiv id}. */
export function parseHfPaper(body: unknown): Facts<"hf"> | null {
  const b = asRecord(body);
  const title = asString(b.title);
  const abstract = asString(b.summary);
  if (!title || !abstract) return null;
  const org = asString(asRecord(b.organization).fullname);
  const models = asArray(b.linkedModels)
    .map(asRecord)
    .filter((m) => m.private !== true && asString(m.id) !== "")
    .sort(
      (a, c) =>
        num(c.likes) - num(a.likes) ||
        asString(a.id).localeCompare(asString(c.id))
    );
  const repo = asString(b.githubRepo);
  return {
    kind: "hf",
    title: title.replace(/\s+/g, " "),
    authors: asArray(b.authors)
      .map((a) => asString(asRecord(a).name))
      .filter(Boolean),
    org: orNull(org),
    abstract,
    aiSummary: orNull(asString(b.ai_summary)),
    keywords: strings(b.ai_keywords),
    upvotes: Math.trunc(num(b.upvotes)),
    githubRepo: githubRepoFromUrl(repo) ?? null,
    githubStars: Math.trunc(num(b.githubStars)),
    projectPage: orNull(asString(b.projectPage)),
    mediaUrls: strings(b.mediaUrls),
    modelRepos: models.map((m) => asString(m.id)),
  };
}

function originPaper(sourceUrl: unknown): string | null {
  const m = /\/paper\/(\d{4}\.\d{4,5})/.exec(asString(sourceUrl));
  return m ? normalizeArxivId(m[1]) : null;
}

function technique(
  raw: unknown,
  kind: TechniqueRef["kind"]
): TechniqueRef | null {
  const t = asRecord(raw);
  const slug = asString(t.slug);
  const name = asString(t.name);
  if (!slug || !name) return null;
  return {
    slug,
    name,
    kind,
    trendScore:
      typeof t.trend_score === "number" && Number.isFinite(t.trend_score)
        ? t.trend_score
        : null,
    originPaper: originPaper(t.source_url),
  };
}

/** GET paperswithcode.co/api/v1/papers/{arxiv id or internal id}. */
export function parsePwcPaper(body: unknown): Facts<"pwc"> | null {
  const b = asRecord(body);
  const pwcId = asString(b.id);
  const title = asString(b.title);
  if (!pwcId || !title) return null;
  const refs = (list: unknown, kind: TechniqueRef["kind"]) =>
    asArray(list)
      .map((t) => technique(t, kind))
      .filter((t): t is TechniqueRef => t !== null);
  const rank = b.trending_rank;
  return {
    kind: "pwc",
    pwcId,
    title: title.replace(/\s+/g, " "),
    authors: strings(b.authors),
    tldr: orNull(asString(b.tldr)),
    abstract: orNull(asString(b.abstract)),
    tasks: refs(b.tasks, "task"),
    methods: refs(b.methods, "method"),
    modelRepos: asArray(b.hf_models)
      .map(modelRepo)
      .filter((r): r is string => r !== null),
    orgs: asArray(b.organizations)
      .map((o) => asString(asRecord(o).name))
      .filter(Boolean),
    trendingRank:
      typeof rank === "number" && Number.isFinite(rank) && rank >= 1
        ? Math.trunc(rank)
        : null,
  };
}

/** The GitHub repo paperswithcode.co names as the paper's source, when it is one. */
export function pwcSourceRepo(body: unknown): string | null {
  const b = asRecord(body);
  return githubRepoFromUrl(b.source_url) ?? githubRepoFromUrl(b.url_abs);
}

/** Every X post link inside a source body (paperswithcode.co's own x_threads field, a README). */
export function pwcThreadIds(body: unknown): string[] {
  const threads = asRecord(body).x_threads;
  return threads ? xStatusIds(JSON.stringify(threads)) : [];
}

function stripMarkdownNoise(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(
      /<\/?(?:p|div|a|br|center|picture|source|span|sup|sub)\b[^>]*>/gi,
      ""
    )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A repo README (raw markdown, or Firecrawl's markdown of the repo page). */
export function parseReadme(
  text: string,
  repo: string,
  stars: number
): Facts<"repo"> | null {
  const readme = cut(stripMarkdownNoise(text), README_MAX);
  if (readme.length < 40) return null;
  return { kind: "repo", repo, stars: Math.trunc(num(stars)), readme };
}

/** A Hugging Face model card: the README with its YAML front matter removed. */
export function parseModelCard(
  text: string,
  repo: string
): Facts<"model-card"> | null {
  const body = stripMarkdownNoise(text.replace(/^---\n[\s\S]*?\n---\n/, ""));
  const card = cut(body, MODEL_CARD_MAX);
  if (card.length < 40) return null;
  return { kind: "model-card", repo, text: card };
}

const fold = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** True when the account's display name is one of the paper's author names. */
export function isAuthorName(
  name: string,
  authors: readonly string[]
): boolean {
  const n = fold(name);
  if (!n) return false;
  return authors.some((a) => fold(a) === n);
}

function pickVideo(raw: unknown): VideoFile | null {
  const v = asRecord(raw);
  const formats = asArray(v.formats).map(asRecord);
  const mp4 = formats
    .filter((f) => asString(f.container) === "mp4" && asString(f.url))
    .sort((a, b) => num(b.bitrate) - num(a.bitrate))[0];
  const hls = formats.find((f) => asString(f.container) === "m3u8");
  const mp4Url = asString(mp4?.url) || asString(v.url);
  if (!mp4Url) return null;
  return {
    mp4Url,
    hlsUrl: hls ? asString(hls.url) : null,
    posterUrl: asString(v.thumbnail_url),
    durationSec: num(v.duration),
    width: Math.trunc(num(v.width)),
    height: Math.trunc(num(v.height)),
  };
}

/** GET api.fxtwitter.com/2/thread/{id}: the post, the author's own follow-ups and the first video. */
export function parseFxThread(
  body: unknown,
  paperAuthors: readonly string[]
): Facts<"x"> | null {
  const b = asRecord(body);
  const status = asRecord(b.status);
  const postId = asString(status.id);
  const author = asRecord(status.author);
  const handle = asString(author.screen_name);
  if (!postId || !handle) return null;
  const mine = new Map<string, Record<string, unknown>>();
  for (const t of [status, ...asArray(b.thread).map(asRecord)]) {
    const id = asString(t.id);
    if (id && asString(asRecord(t.author).screen_name) === handle)
      mine.set(id, t);
  }
  const posts = [...mine.values()];
  const texts = posts.map((t) => asString(t.text)).filter(Boolean);
  const text = asString(status.text);
  if (!text) return null;
  let used = 0;
  const thread: string[] = [];
  for (const t of texts) {
    if (used + t.length > THREAD_MAX) break;
    thread.push(t);
    used += t.length;
  }
  const video = posts
    .map((t) => asArray(asRecord(t.media).videos)[0])
    .map(pickVideo)
    .find((v) => v !== null);
  const name = asString(author.name);
  return {
    kind: "x",
    postId,
    handle: `@${handle}`,
    name,
    isAuthor: isAuthorName(name, paperAuthors),
    text,
    thread,
    likes: Math.trunc(num(status.likes)),
    reposts: Math.trunc(num(status.reposts ?? status.retweets)),
    views: Math.trunc(num(status.views)),
    video: video ?? null,
  };
}

// ---- full text -----------------------------------------------------------

export interface FullText {
  sections: { heading: string; text: string }[];
  captions: string[];
  /** Each table as its caption, then one line per row with cells split by " | ". */
  tables?: string[];
  /** The paper's first real figure (an absolute arXiv URL), when the page has one. */
  figure?: string | null;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function htmlText(html: string): string {
  return html
    .replace(/<math\b[^>]*alttext="([^"]*)"[\s\S]*?<\/math>/g, " $1 ")
    .replace(/<(script|style|table|figure)\b[\s\S]*?<\/\1>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1] === "x" || e[1] === "X"
              ? Number.parseInt(e.slice(2), 16)
              : Number(e.slice(1))
          )
        : (ENTITIES[e] ?? m)
    )
    .replace(/\s+/g, " ")
    .trim();
}

const TABLE_MAX = 2_500;

/** The tables of an arXiv HTML page. A table too long to read whole is left out, never cut inside a row. */
function arxivTables(html: string): string[] {
  return [
    ...html.matchAll(
      /<figure\b[^>]*class="[^"]*ltx_table[^"]*"[^>]*>([\s\S]*?)<\/figure>/g
    ),
  ].flatMap(([, figure]) => {
    const caption = htmlText(
      /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/.exec(figure)?.[1] ?? ""
    );
    const rows = [...figure.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
      .map(([, row]) =>
        [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/g)]
          .map(([, cell]) => htmlText(cell))
          .filter(Boolean)
          .join(" | ")
      )
      .filter(Boolean);
    const text = [caption, ...rows].filter(Boolean).join("\n");
    return rows.length > 1 && text.length <= TABLE_MAX ? [text] : [];
  });
}

/** Top-level sections and figure captions of an arXiv HTML page (LaTeXML). */
export function arxivFullText(html: string): FullText {
  const captions = [
    ...html.matchAll(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/g),
  ].map((m) => htmlText(m[1]));
  const starts = [
    ...html.matchAll(/<section id="S\d+" class="ltx_section">/g),
  ].map((m) => m.index ?? 0);
  const sections = starts.map((start, i) => {
    const body = html.slice(start, starts[i + 1] ?? html.length);
    const heading = htmlText(
      /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body)?.[1] ?? ""
    ).replace(/^\d+\s*/, "");
    const text = [
      ...body.matchAll(/<p\b[^>]*class="ltx_p"[^>]*>([\s\S]*?)<\/p>/g),
    ]
      .map((m) => htmlText(m[1]))
      .join(" ");
    return { heading, text };
  });
  return { sections, captions, tables: arxivTables(html) };
}

/** Sections of a markdown page (Firecrawl's read of an arXiv PDF), split on # and ## headings. */
export function markdownFullText(md: string): FullText {
  const sections: FullText["sections"] = [];
  let current: { heading: string; lines: string[] } | null = null;
  const captions: string[] = [];
  for (const line of md.split("\n")) {
    const h = /^#{1,2}\s+(.+?)\s*#*$/.exec(line);
    if (h) {
      if (current)
        sections.push({
          heading: current.heading,
          text: current.lines.join(" "),
        });
      current = { heading: h[1].replace(/^\d+(\.\d+)*\s*/, ""), lines: [] };
      continue;
    }
    if (/^(?:Figure|Fig\.)\s*\d+[.:]/.test(line.trim()))
      captions.push(line.trim());
    if (current) current.lines.push(line.trim());
  }
  if (current)
    sections.push({ heading: current.heading, text: current.lines.join(" ") });
  return {
    sections: sections.map((s) => ({
      heading: s.heading,
      text: s.text.replace(/\s+/g, " ").trim(),
    })),
    captions,
  };
}

/** Nothing usable: fewer than 3 sections or under 2,000 characters of text. */
export function usableFullText(f: FullText): boolean {
  const chars = f.sections.reduce((n, s) => n + s.text.length, 0);
  return f.sections.length >= 3 && chars >= 2_000;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** The stored part of a full text: its size, a hash and the headings. The text itself is dropped. */
export async function fullTextFacts(f: FullText): Promise<Facts<"fulltext">> {
  const joined = f.sections.map((s) => `${s.heading}\n${s.text}`).join("\n\n");
  return {
    kind: "fulltext",
    sha256: await sha256Hex(joined),
    chars: f.sections.reduce((n, s) => n + s.text.length, 0),
    headings: f.sections.map((s) => s.heading).filter(Boolean),
    captions: f.captions.length,
  };
}

// ---- schedule ------------------------------------------------------------

const HOUR = 3600;
/** A dossier is swept at first sight, then 6, 24 and 72 hours after the paper was first seen, then frozen. */
export const SWEEP_OFFSETS_SEC = [6 * HOUR, 24 * HOUR, 72 * HOUR] as const;

/** When the next sweep is due, epoch seconds, or null once the last offset has passed. */
export function nextDossierDue(
  firstSeenAt: number,
  nowSec: number
): number | null {
  for (const offset of SWEEP_OFFSETS_SEC)
    if (firstSeenAt + offset > nowSec) return firstSeenAt + offset;
  return null;
}
