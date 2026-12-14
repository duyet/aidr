/**
 * What one public source says about one paper (plans/paper-analyzer-2026-12/
 * DESIGN.md §3 and §6, unit 3). One row of `paper_sources` per (paper, kind,
 * url); `facts` holds the variant below without its meta. Facts are plain
 * JSON built in a fixed key order, so an unchanged source serialises to the
 * same string and the upsert skips it.
 *
 * The full text is never stored (owner decision, 2026-12-14): a `fulltext`
 * row keeps its url, a hash, its size and its section headings, and the deck
 * step fetches the text again when it writes a deck.
 */

/** How a source was read. "firecrawl" means the plain fetch was blocked or empty. */
export type Via = "fetch" | "firecrawl";

export interface SourceMeta {
  url: string;
  fetchedAt: number;
  via: Via;
}

export interface TechniqueRef {
  slug: string;
  name: string;
  kind: "method" | "task";
  trendScore: number | null;
  /** arXiv id of the paper that introduced it, when paperswithcode.co names one. */
  originPaper: string | null;
}

export interface VideoFile {
  mp4Url: string;
  hlsUrl: string | null;
  posterUrl: string;
  durationSec: number;
  width: number;
  height: number;
}

export type SourceFacts =
  | {
      kind: "hf";
      title: string;
      authors: string[];
      org: string | null;
      abstract: string;
      aiSummary: string | null;
      keywords: string[];
      upvotes: number;
      githubRepo: string | null;
      githubStars: number;
      projectPage: string | null;
      mediaUrls: string[];
      /** Hugging Face model repos linked to the paper, most liked first. */
      modelRepos: string[];
    }
  | {
      kind: "pwc";
      pwcId: string;
      title: string;
      authors: string[];
      tldr: string | null;
      abstract: string | null;
      tasks: TechniqueRef[];
      methods: TechniqueRef[];
      modelRepos: string[];
      orgs: string[];
      trendingRank: number | null;
    }
  | {
      kind: "fulltext";
      /** SHA-256 of the extracted section text, hex. */
      sha256: string;
      chars: number;
      headings: string[];
      captions: number;
    }
  | { kind: "repo"; repo: string; stars: number; readme: string }
  | {
      kind: "x";
      postId: string;
      handle: string;
      name: string;
      isAuthor: boolean;
      text: string;
      thread: string[];
      likes: number;
      reposts: number;
      views: number;
      video: VideoFile | null;
    }
  | { kind: "model-card"; repo: string; text: string };

export type PaperSource = SourceMeta & SourceFacts;

export type SourceKind = SourceFacts["kind"];

/** The kinds a sweep tries, in the order it spends its subrequests. */
export const SOURCE_KINDS: readonly SourceKind[] = [
  "hf",
  "pwc",
  "fulltext",
  "repo",
  "x",
  "model-card",
];
