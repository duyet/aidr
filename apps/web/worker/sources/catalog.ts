/**
 * THE declarative source registry.
 *
 * One row = one source. Adding, renaming, re-pointing, or disabling a source
 * is a one-line change *here*; `seed.ts` (the pre-migration runtime seed), the
 * generated migration, and the `/api/system/sources` + `/data` admin surfaces
 * all read this list, so the three can no longer drift apart.
 *
 * ## Ownership rules (deliberate, and load-bearing)
 *
 * - **This registry owns `name`, `type`, and `config` for the ids it declares.**
 *   The seed upserts those three on conflict, so a fixed feed URL actually
 *   reaches production instead of being pinned to whatever the row already
 *   held. That is the whole point of the file.
 * - **`enabled` is operator-owned and is NEVER written by the seed.** Turning a
 *   noisy source off must survive every subsequent run; re-enabling it is one
 *   `upsert_source` call (or a one-word edit here).
 * - **Rows this registry does not declare are entirely operator-owned.** An
 *   operator can add a new `rss` source through the existing
 *   `upsert_source` admin tool with no deploy and this file will never touch
 *   it. See `worker/README.md` → "Add a source without a deploy".
 *
 * ## Config keys the `rss` adapter understands
 *
 * | key | meaning |
 * | --- | --- |
 * | `feed` | the RSS/Atom URL (required) |
 * | `homepage` | publisher home, used for the favicon/logo in `/data` |
 * | `sourceLang` | `"en"` (default) or `"vi"`. `"vi"` is explicit metadata that puts the item on the real VI→EN translation-QA path; it is never inferred from diacritics. |
 * | `maxItems` | flood gate: hard cap on items returned per fetch, applied newest-first **after** the since-window filter. Bounds per-run LLM volume for firehose feeds. |
 * | `keywordFilter` | named title pre-filter (`"ai"`). Reuses the same regex the HN adapter uses. Applied *before* `maxItems` so the cap is filled with relevant items. |
 * | `timezone` | a fixed UTC offset (`"+07:00"`) for a feed whose dates carry no zone. Applied only to a date string that has none; a date with a zone is never shifted. |
 * | `minRequestIntervalMs` | per-host minimum spacing between fetches. Needed for hosts that reject concurrent requests (arXiv asks for ≥3s between API calls). Serialises same-host fetches across the workflow's parallel source groups; the fetch itself still goes through the single `enrich.ts` boundary. |
 *
 * ## Staleness
 *
 * `staleAfterRuns` is how many *consecutive* runs may return zero items before
 * the source is flagged. The default is a week; see `staleAfterRunsFor`.
 */

/** Adapter key. Kept as a plain string union-ish alias so a typo in `type`
 *  is a `Record` lookup miss at runtime (`adapters[type]`) rather than a
 *  silently-forgotten source. `push` is the no-adapter pseudo-type used by
 *  operator-pushed items. */
export type SourceType =
  | "hn"
  | "huggingnews"
  | "lobsters"
  | "rss"
  | "anthropic"
  | "marketbrief"
  | "xai"
  | "githubreleases"
  | "hfpapers"
  | "hfmodels"
  | "hftrending"
  | "openrouter"
  | "push";

export interface SourceSpec {
  id: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
  /**
   * Consecutive zero-item runs before this source is surfaced as stale.
   * Omit to take `DEFAULT_STALE_AFTER_RUNS`.
   */
  staleAfterRuns?: number;
  /**
   * Sources that mirror each other share a family, so the top lists can cap
   * them together (`worker/source-diversity.ts`). Omit to use the id.
   */
  family?: string;
  /**
   * `"reader"` when the adapter's points/comments are reader votes and
   * discussion (HN, Lobsters), the only engagement `rank_score` counts.
   * Omit (`"none"`) when they mean something else, e.g. an aggregator's
   * author/tweet counts.
   */
  engagement?: "reader" | "none";
  /**
   * The organizations whose own newsroom or blog this is (`["Cloudflare"]`
   * for blog.cloudflare.com). An official item becomes its story's
   * canonical over aggregator rewrites (`worker/dedupe.ts`). Omit for
   * press, aggregators and community sites.
   */
  official?: readonly string[];
  /** Why this row exists / why these settings. Rendered into the PR evidence. */
  note?: string;
  /**
   * A new source that has not earned a full slot yet. `source-catalog.test.ts`
   * holds probation rows to `PROBATION_MAX_ITEMS`, no reader engagement, and
   * `official` only for a first-party feed on its own host. Graduating is
   * deleting this flag (ALGORITHM.md, "Probation").
   */
  probation?: true;
}

export const PROBATION_MAX_ITEMS = 2;

/**
 * Default "this feed has rotted" threshold, in consecutive runs.
 *
 * Measured against the live feed cadence rather than picked for a round
 * number: runs are every 30 minutes (ALGORITHM.md § Scheduling), so 336
 * runs is seven days. Every source in this registry has historically published at least
 * weekly — `lastweekin-ai` is a weekly newsletter, `mit-tr-ai` /
 * `google-research` publish a few times a week — so a two-day threshold
 * (the "e.g. 48 runs" in #230) would flag healthy low-frequency sources as
 * stale most of the time, which is exactly the false positive that makes an
 * alarm worthless. A week of complete silence from a feed that used to
 * deliver is the real rot signal: a moved URL, a redesigned feed, a paywall,
 * or a dead host.
 */
export const DEFAULT_STALE_AFTER_RUNS = 336;

/**
 * Consecutive `fetch_failed` runs before a source is flagged `failing`
 * (48 runs, one day at the 30-minute cadence). Separate from the stale
 * threshold: an empty feed can be normal for a week, but a host that answers
 * every request with a non-2xx is broken from the first run. Five sources sat
 * at `fetch_failed` for 135 to 517 runs: only the 336-run empty streak existed
 * (a failed fetch counts there too), so `xai` and `arstechnica-ai` were flagged
 * after 14 days and `reddit-*` never.
 */
export const FETCH_FAILED_ALERT_RUNS = 48;

/**
 * arXiv was left out of the 0027 registry and added later as `ARXIV_SOURCE`
 * (0030). The two halves of the original decision are recorded here; the 0027
 * migration header points at them.
 *
 * **1. The API endpoint is robots-disallowed, so it is out.**
 * `export.arxiv.org/robots.txt` is `User-agent: * / Disallow: /`, and
 * `arxiv.org/robots.txt` explicitly lists `Disallow: /api`. The Atom API at
 * `export.arxiv.org/api/query?search_query=cat%3Acs.AI&…` — which is what
 * makes a sortable, newest-first flood gate possible — therefore cannot be
 * used under this repo's rule that no source may circumvent a robots.txt
 * disallow. (arXiv publishes separate API terms of use at 1 request / 3s; the
 * robots disallow is the stricter of the two and it is the one this repo has
 * committed to honouring.)
 *
 * **2. The one allowed surface could not be verified live.**
 * `rss.arxiv.org` has no robots.txt (HTTP 404), so nothing is disallowed
 * there, and it is arXiv's officially announced syndication feed. It is RSS
 * rather than Atom — which the `rss` adapter already parses — and it is
 * already ordered newest-first, so the `keywordFilter` + newest-first
 * `maxItems` gate applies to it unchanged. But it declares
 * `<skipDays>Saturday, Sunday</skipDays>`, so at the time of this change it
 * served an empty channel and the next announcement was not due until Monday
 * 04:00 UTC. The acceptance bar for a new source is >=1 usable item with a
 * title, an absolute URL, and a date, verified live; a source added without
 * that evidence is worse than no source, so it waited.
 */
export const ARXIV_NOT_ADDED_REASON = `arXiv was left out of the 0027 registry: export.arxiv.org/robots.txt is Disallow-all and
arxiv.org/robots.txt lists Disallow: /api, so the sortable Atom API cannot be
used; and the one allowed surface (rss.arxiv.org, which has no robots.txt)
was serving an empty channel because it declares skipDays for Saturday and
Sunday, so it could not be verified live. ARXIV_SOURCE added it later from
rss.arxiv.org.`;

/** Exactly the rows generated into the already-applied 0027 migration. */
const REGISTRY_0027: readonly SourceSpec[] = [
  {
    id: "hn",
    name: "Hacker News",
    type: "hn",
    engagement: "reader",
    config: {
      query:
        "AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek",
    },
    enabled: true,
  },
  {
    id: "huggingnews",
    name: "HuggingNews",
    type: "huggingnews",
    config: {},
    enabled: true,
    // Same stories, same slugs as marketbrief.now (D1, 2026-10-01).
    family: "aggregator",
  },
  {
    id: "lobsters",
    name: "Lobsters",
    type: "lobsters",
    engagement: "reader",
    config: { tags: ["ai", "ml", "vibecoding"] },
    enabled: true,
  },

  {
    id: "openai",
    name: "OpenAI News",
    official: ["OpenAI"],
    type: "rss",
    config: {
      feed: "https://openai.com/news/rss.xml",
      homepage: "https://openai.com",
    },
    enabled: true,
  },
  {
    id: "anthropic",
    name: "Anthropic News",
    official: ["Anthropic"],
    type: "anthropic",
    config: { homepage: "https://www.anthropic.com" },
    enabled: true,
    note: "No official RSS; the adapter scrapes the /news listing.",
  },
  {
    id: "google-ai",
    name: "Google AI Blog",
    official: ["Google"],
    type: "rss",
    config: {
      feed: "https://blog.google/technology/ai/rss/",
      homepage: "https://blog.google",
    },
    enabled: true,
  },
  {
    id: "hf-blog",
    name: "Hugging Face Blog",
    official: ["Hugging Face"],
    type: "rss",
    config: {
      feed: "https://huggingface.co/blog/feed.xml",
      homepage: "https://huggingface.co",
    },
    enabled: true,
  },
  {
    id: "marketbrief",
    name: "MarketBrief",
    type: "marketbrief",
    config: { homepage: "https://marketbrief.now", topics: ["ai"] },
    enabled: true,
    family: "aggregator",
    note: "AI hub only — war/politics stay out by product decision.",
  },
  {
    id: "xai",
    name: "xAI News",
    official: ["xAI"],
    type: "xai",
    config: { homepage: "https://x.ai", sitemap: "https://x.ai/sitemap.xml" },
    enabled: true,
  },
  {
    id: "deepmind",
    name: "DeepMind Blog",
    official: ["DeepMind", "Google"],
    type: "rss",
    config: {
      feed: "https://deepmind.google/blog/rss.xml",
      homepage: "https://deepmind.google",
    },
    enabled: true,
  },
  {
    id: "aws-ml",
    name: "AWS ML Blog",
    official: ["AWS", "Amazon"],
    type: "rss",
    config: {
      feed: "https://aws.amazon.com/blogs/machine-learning/feed/",
      homepage: "https://aws.amazon.com/blogs/machine-learning/",
    },
    enabled: true,
  },
  {
    id: "google-dev",
    name: "Google Developers Blog",
    official: ["Google"],
    type: "rss",
    config: {
      feed: "https://developers.googleblog.com/rss/",
      homepage: "https://developers.googleblog.com",
    },
    enabled: true,
  },

  {
    id: "mit-tr-ai",
    name: "MIT Tech Review AI",
    type: "rss",
    config: {
      feed: "https://www.technologyreview.com/topic/artificial-intelligence/feed/",
      homepage:
        "https://www.technologyreview.com/topic/artificial-intelligence/",
    },
    enabled: true,
  },
  {
    id: "marktechpost",
    name: "MarkTechPost",
    type: "rss",
    config: {
      feed: "https://www.marktechpost.com/feed/",
      homepage: "https://www.marktechpost.com/",
    },
    enabled: true,
  },
  {
    id: "google-research",
    name: "Google Research Blog",
    official: ["Google"],
    type: "rss",
    config: {
      feed: "https://research.google/blog/rss/",
      homepage: "https://research.google/blog/",
    },
    enabled: true,
  },
  {
    id: "simonwillison",
    name: "Simon Willison",
    type: "rss",
    config: {
      feed: "https://simonwillison.net/atom/everything/",
      homepage: "https://simonwillison.net/",
    },
    enabled: true,
  },
  {
    id: "the-decoder",
    name: "The Decoder",
    type: "rss",
    config: {
      feed: "https://the-decoder.com/feed/",
      homepage: "https://the-decoder.com/",
    },
    enabled: true,
  },
  {
    id: "mit-news-ai",
    name: "MIT News AI",
    type: "rss",
    config: {
      feed: "https://news.mit.edu/rss/topic/artificial-intelligence2",
      homepage: "https://news.mit.edu/",
    },
    enabled: true,
  },
  {
    id: "lastweekin-ai",
    name: "Last Week in AI",
    type: "rss",
    config: {
      feed: "https://lastweekin.ai/feed",
      homepage: "https://lastweekin.ai/",
    },
    enabled: true,
  },

  {
    id: "vnexpress-tech",
    name: "VnExpress Khoa học & Công nghệ",
    type: "rss",
    config: {
      feed: "https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss",
      homepage: "https://vnexpress.net/khoa-hoc-cong-nghe",
      // Explicit, declared metadata. This is what puts the item on the real
      // VI→EN translation-QA path (ALGORITHM.md § Translate): an English
      // candidate is generated by ANYROUTER_ENGLISH_TRANSLATE_MODEL and then
      // independently reviewed by ANYROUTER_REVIEW_MODEL. Without this key
      // the VI→EN branch never runs.
      sourceLang: "vi",
      // 24h newsroom, ~20-30 items/day. Uncapped it would push ~30 new
      // rows through the scorer every run; the cap keeps the per-run new-item
      // count inside the score step's existing 3×5 concurrent wave.
      maxItems: 6,
    },
    enabled: true,
    note: "First VI-native source. Chosen over Tuổi Trẻ because its pubDate is RFC-822 with +0700; see PR.",
  },

  {
    id: "techcrunch-ai",
    name: "TechCrunch AI",
    type: "rss",
    config: {
      feed: "https://techcrunch.com/category/artificial-intelligence/feed/",
      homepage: "https://techcrunch.com/category/artificial-intelligence/",
      maxItems: 6,
    },
    enabled: true,
  },
  {
    id: "theverge-ai",
    name: "The Verge AI",
    type: "rss",
    config: {
      feed: "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml",
      homepage: "https://www.theverge.com/ai-artificial-intelligence",
      maxItems: 6,
    },
    enabled: true,
  },
  {
    id: "arstechnica-ai",
    name: "Ars Technica AI",
    type: "rss",
    config: {
      feed: "https://arstechnica.com/ai/feed/",
      homepage: "https://arstechnica.com/ai/",
      maxItems: 6,
    },
    enabled: true,
  },
  {
    id: "wired-ai",
    name: "WIRED AI",
    type: "rss",
    config: {
      feed: "https://www.wired.com/feed/tag/ai/latest/rss",
      homepage: "https://www.wired.com/tag/artificial-intelligence/",
      maxItems: 6,
    },
    enabled: true,
  },
];

/** Added after 0027 shipped; created in D1 by 0030_arxiv_source.sql. Applied
 *  migrations are immutable, so later rows live outside the 0027 list. */
export const ARXIV_SOURCE: SourceSpec = {
  id: "arxiv-research",
  name: "arXiv cs.AI / cs.LG / cs.CL",
  type: "rss",
  config: {
    // One row, not three: rss.arxiv.org has no robots.txt and accepts a
    // combined category list, so this is one request per run and needs no
    // pacing. Flood-gated: AI keyword pre-filter plus a newest-first cap
    // (the API is robots-disallowed, see ARXIV_NOT_ADDED_REASON).
    feed: "https://rss.arxiv.org/rss/cs.AI+cs.LG+cs.CL",
    homepage: "https://arxiv.org/list/cs.AI/recent",
    keywordFilter: "ai",
    maxItems: 6,
  },
  enabled: true,
  // arXiv accepts no weekend submissions, so its newest submittedDate is
  // frozen from ~Fri 18:00 UTC to ~Mon 00:00 UTC. The 26h since-window keeps
  // the last Friday paper visible until ~Sat 20:00 UTC, leaving a measured
  // ~108 consecutive silent runs at 30 minutes. 144 clears that with margin
  // while still flagging a genuinely dead row inside three days, not a week.
  staleAfterRuns: 144,
};

/**
 * Wider community coverage (#230), created in D1 by
 * `0032_community_source_ranges.sql`. These re-declare rows that 0027 already
 * inserted, so they replace the 0027 entry with the same id (see
 * `SOURCE_REGISTRY`). 0027 itself is applied and stays byte-for-byte as is.
 *
 * - `lobsters.filteredTags`: broad tags verified live on lobste.rs (each
 *   `/t/{tag}.json` returns 25 stories). Lobsters has no other AI tag than
 *   `ai`, `ml` and `vibecoding`, so these are only kept when the title passes
 *   the shared AI keyword list; nothing else reaches the scorer.
 * - `hn.popularMinPoints`: a third Algolia search for stories scoring at least
 *   this much in the window, so a high-score AI story that is neither in the
 *   newest 100 nor on the front page is still seen. Same AI keyword filter.
 *
 * Volume: both additions only add items already passing the AI keyword filter,
 * and duplicates of existing items are dropped by the normal dedupe, so the
 * score batch budget in ALGORITHM.md is unchanged.
 */
export const REGISTRY_0032: readonly SourceSpec[] = [
  {
    id: "hn",
    name: "Hacker News",
    type: "hn",
    engagement: "reader",
    config: {
      query:
        "AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek",
      popularMinPoints: 40,
    },
    enabled: true,
  },
  {
    id: "lobsters",
    name: "Lobsters",
    type: "lobsters",
    engagement: "reader",
    config: {
      tags: ["ai", "ml", "vibecoding"],
      filteredTags: ["programming", "compsci", "devops", "security"],
    },
    enabled: true,
  },
];

/** Added on 2026-10-01; created in D1 by 0036_cloudflare_blog_source.sql.
 *  The blog covers far more than AI (networking, security, DNS), so the
 *  shared AI keyword filter and a small cap keep only the AI posts (Workers
 *  AI, AI Gateway, agents, Vectorize) and never flood the scorer. */
export const CLOUDFLARE_BLOG_SOURCE: SourceSpec = {
  id: "cloudflare-blog",
  name: "Cloudflare Blog",
  official: ["Cloudflare"],
  type: "rss",
  config: {
    feed: "https://blog.cloudflare.com/rss/",
    homepage: "https://blog.cloudflare.com",
    keywordFilter: "ai",
    maxItems: 5,
  },
  enabled: true,
  // After the AI filter it can go two weeks without a match.
  staleAfterRuns: 672,
};

/** Later migrations replace earlier rows with the same id, in order. */
export function mergeRegistryRows(
  ...layers: readonly (readonly SourceSpec[])[]
): SourceSpec[] {
  const byId = new Map<string, SourceSpec>();
  for (const spec of layers.flat()) byId.set(spec.id, spec);
  return [...byId.values()];
}

/** 0043. Same HN row as 0032, with a wider query so a new model release,
 * a new kind of model, or a new AI lab is searchable before the title gate. */
export const HN_SCOPE_SOURCE: SourceSpec = {
  id: "hn",
  name: "Hacker News",
  type: "hn",
  engagement: "reader",
  config: {
    query:
      'AI OR LLM OR GPT OR Claude OR Gemini OR OpenAI OR Anthropic OR DeepSeek OR "language model" OR "foundation model" OR "open weights" OR "AI lab" OR "world model" OR "video model"',
    popularMinPoints: 40,
  },
  enabled: true,
};

/**
 * 0044. Caps the two aggregators and adds AI labs, vendors and newsletters,
 * each verified live on 2026-10-02 (HTTP 200, parseable, dated items).
 *
 * - `marketbrief` / `huggingnews`: D1 over 7 days showed huggingnews is an
 *   exact title mirror of marketbrief (321 of 321 titles in 3 days) and the
 *   pair made 321 of ~640 fetched items; 30-minute runs had a median of 3 new
 *   items and 80% of runs had 6 or fewer, so 6 matches the other newsrooms
 *   and only trims bursts, which later runs pick up.
 * - Broad vendor feeds use `keywordFilter` + a small `maxItems`; single-topic
 *   labs and newsletters only get a cap.
 * - Evaluated and left out: Qwen (newest post 2025), Replicate (newest post
 *   2026-04), BAIR (2026-07), Meta AI / Cohere / Perplexity / Stability /
 *   LangChain / DeepSeek / Microsoft AI (404, 403, 410 or no feed items),
 *   GitHub release feeds for Ollama, vLLM and llama.cpp (titles are bare
 *   version tags, so nothing for the scorer to judge; 0057 adds Ollama, vLLM,
 *   Transformers and Codex releases through the GitHub API with a synthesized
 *   "<project> <tag>" title, minor releases only).
 */
export const REGISTRY_0044: readonly SourceSpec[] = [
  {
    id: "huggingnews",
    name: "HuggingNews",
    type: "huggingnews",
    config: { maxItems: 6 },
    enabled: true,
    family: "aggregator",
  },
  {
    id: "marketbrief",
    name: "MarketBrief",
    type: "marketbrief",
    config: {
      homepage: "https://marketbrief.now",
      topics: ["ai"],
      maxItems: 6,
    },
    enabled: true,
    family: "aggregator",
  },
  {
    id: "mistral",
    name: "Mistral AI",
    official: ["Mistral"],
    type: "rss",
    config: {
      feed: "https://mistral.ai/news/rss",
      homepage: "https://mistral.ai/news",
      maxItems: 4,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "nvidia-blog",
    name: "NVIDIA Blog",
    official: ["Nvidia"],
    type: "rss",
    config: {
      feed: "https://blogs.nvidia.com/feed/",
      homepage: "https://blogs.nvidia.com",
      keywordFilter: "ai",
      maxItems: 4,
    },
    enabled: true,
  },
  {
    id: "nvidia-dev",
    name: "NVIDIA Developer Blog",
    official: ["Nvidia"],
    type: "rss",
    config: {
      feed: "https://developer.nvidia.com/blog/feed/",
      homepage: "https://developer.nvidia.com/blog",
      keywordFilter: "ai",
      maxItems: 4,
    },
    enabled: true,
  },
  {
    id: "microsoft-research",
    name: "Microsoft Research",
    official: ["Microsoft"],
    type: "rss",
    config: {
      feed: "https://www.microsoft.com/en-us/research/feed/",
      homepage: "https://www.microsoft.com/en-us/research/blog/",
      keywordFilter: "ai",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "apple-ml",
    name: "Apple Machine Learning Research",
    official: ["Apple"],
    type: "rss",
    config: {
      feed: "https://machinelearning.apple.com/rss.xml",
      homepage: "https://machinelearning.apple.com",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "together-ai",
    name: "Together AI",
    official: ["Together AI"],
    type: "rss",
    config: {
      feed: "https://www.together.ai/blog/rss.xml",
      homepage: "https://www.together.ai/blog",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "github-ai",
    name: "GitHub Blog AI & ML",
    official: ["GitHub"],
    type: "rss",
    config: {
      feed: "https://github.blog/ai-and-ml/feed/",
      homepage: "https://github.blog/ai-and-ml/",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "latent-space",
    name: "Latent Space",
    type: "rss",
    config: {
      feed: "https://www.latent.space/feed",
      homepage: "https://www.latent.space",
      maxItems: 3,
    },
    enabled: true,
  },
  {
    id: "interconnects",
    name: "Interconnects",
    type: "rss",
    config: {
      feed: "https://www.interconnects.ai/feed",
      homepage: "https://www.interconnects.ai",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "import-ai",
    name: "Import AI",
    type: "rss",
    config: {
      feed: "https://importai.substack.com/feed",
      homepage: "https://importai.substack.com",
      maxItems: 2,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "bens-bites",
    name: "Ben's Bites",
    type: "rss",
    config: {
      feed: "https://www.bensbites.com/feed",
      homepage: "https://www.bensbites.com",
      maxItems: 3,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "ahead-of-ai",
    name: "Ahead of AI",
    type: "rss",
    config: {
      feed: "https://magazine.sebastianraschka.com/feed",
      homepage: "https://magazine.sebastianraschka.com",
      maxItems: 2,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
];

/**
 * Added on 2026-10-06; created in D1 by `0051_social_trending_sources.sql`.
 *
 * "Trending on X" is not fetchable: the X API is pay-per-use ($0.005 per
 * post read, 7-day search only), Nitter is offline, RSSHub's twitter routes
 * 503, and x.com 403s datacenter egress. The three AI subreddits' `hot/.rss`
 * and Techmeme's feed are the social-trending proxy — they surface what the
 * community is actually discussing. Reddit item URLs are the comments
 * permalinks (the .rss <link>), which is the discussion signal itself; the
 * shared "reddit" family keeps the three from jointly dominating the top
 * lists. No `engagement` flag: the feed carries no vote counts.
 *
 * `vnexpress-tech` is re-declared `enabled: false` — the registry carries
 * the intent and the migration's UPDATE flips the production row (`enabled`
 * is operator-owned; the runtime seed never writes it). It was the only
 * `sourceLang: "vi"` row, so the VI→EN translate path idles until another
 * vi source joins.
 */
export const REGISTRY_0051: readonly SourceSpec[] = [
  {
    id: "vnexpress-tech",
    name: "VnExpress Khoa học & Công nghệ",
    type: "rss",
    config: {
      feed: "https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss",
      homepage: "https://vnexpress.net/khoa-hoc-cong-nghe",
      sourceLang: "vi",
      maxItems: 6,
    },
    enabled: false,
  },
  {
    id: "reddit-ml",
    name: "r/MachineLearning",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/MachineLearning/hot/.rss",
      homepage: "https://www.reddit.com/r/MachineLearning/",
      // Three rows share the www.reddit.com host inside one parallel fetch
      // group; reddit 429s unauthenticated bursts, so same-host requests
      // serialise at 3s (measured: rapid bursts 429, spaced 200s).
      minRequestIntervalMs: 3000,
      maxItems: 6,
    },
    enabled: true,
  },
  {
    id: "reddit-localllama",
    name: "r/LocalLLaMA",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/LocalLLaMA/hot/.rss",
      homepage: "https://www.reddit.com/r/LocalLLaMA/",
      minRequestIntervalMs: 3000,
      maxItems: 4,
    },
    enabled: true,
  },
  {
    id: "reddit-singularity",
    name: "r/singularity",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/singularity/hot/.rss",
      homepage: "https://www.reddit.com/r/singularity/",
      // Broadest of the three — futurology drift — so the shared AI title
      // filter applies here even though the subreddit is the scope.
      keywordFilter: "ai",
      minRequestIntervalMs: 3000,
      maxItems: 4,
    },
    enabled: true,
  },
  {
    id: "techmeme",
    name: "Techmeme",
    type: "rss",
    config: {
      feed: "https://www.techmeme.com/feed.xml",
      homepage: "https://www.techmeme.com/",
      keywordFilter: "ai",
      maxItems: 6,
    },
    enabled: true,
  },
];

const WORKERS_BLOCKED_NOTE =
  "Disabled in 0057: answers the Worker with HTTP 403 on every run";

/**
 * 0057 (2026-10-11). Source audit from /api/system/sources.
 *
 * Disabled, with the reason in `note` (the migration flips the production
 * rows, since `enabled` is operator-owned): `reddit-*` and `xai` fetch_failed
 * for 135 to 517 runs with 0 items ever (Reddit and x.ai refuse Workers
 * egress, though both answer from a laptop). `ahead-of-ai` produced nothing
 * in 409 runs; its feed is alive (newest post 2026-09-29, a post every two
 * to three weeks), so this one is a quiet-feed call, not a broken fetch.
 * `arstechnica-ai` (fetch_failed for 517 runs) moves to the
 * feeds.arstechnica.com technology-lab feed; 7 of its 20 titles pass the AI
 * keyword filter on 2026-10-11, so the filter is added with the URL.
 * `mistral` is unchanged: its feed parses (89 items on 2026-10-11) and the
 * only post since it was seeded, Mistral Large 4 on 2026-10-06, was already
 * stored from docs.mistral.ai.
 *
 * Added on probation (`PROBATION_MAX_ITEMS` per run, no reader engagement),
 * every endpoint checked against its robots.txt on 2026-10-11:
 * - GitHub releases through api.github.com, not `releases.atom`: github.com
 *   disallows `/*.atom$` for every crawler. Minor `x.y.0` tags only. Not
 *   added: llama.cpp (tags are build numbers, no minor to filter on) and
 *   Claude Code (2.1.N, a minor bump almost never happens).
 * - HF daily papers, OpenRouter new models, five HF organizations' new models.
 * - Ai2 (official) and Genk AI (Vietnamese, dates carry a UTC+7 zone today,
 *   `timezone` covers a feed that drops it).
 *
 * Rows on a shared host (github, huggingface, openrouter) carry no `feed` or
 * `homepage`, so `sourceSpecForUrl` cannot claim an unrelated github.com or
 * huggingface.co link for them, and none is `official`.
 */
export const REGISTRY_0058: readonly SourceSpec[] = [
  {
    id: "reddit-ml",
    name: "r/MachineLearning",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/MachineLearning/hot/.rss",
      homepage: "https://www.reddit.com/r/MachineLearning/",
      minRequestIntervalMs: 3000,
      maxItems: 6,
    },
    enabled: false,
    note: `${WORKERS_BLOCKED_NOTE} (135+ runs, 0 items); Reddit refuses Workers egress.`,
  },
  {
    id: "reddit-localllama",
    name: "r/LocalLLaMA",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/LocalLLaMA/hot/.rss",
      homepage: "https://www.reddit.com/r/LocalLLaMA/",
      minRequestIntervalMs: 3000,
      maxItems: 4,
    },
    enabled: false,
    note: `${WORKERS_BLOCKED_NOTE} (135+ runs, 0 items); Reddit refuses Workers egress.`,
  },
  {
    id: "reddit-singularity",
    name: "r/singularity",
    type: "rss",
    family: "reddit",
    config: {
      feed: "https://www.reddit.com/r/singularity/hot/.rss",
      homepage: "https://www.reddit.com/r/singularity/",
      keywordFilter: "ai",
      minRequestIntervalMs: 3000,
      maxItems: 4,
    },
    enabled: false,
    note: `${WORKERS_BLOCKED_NOTE} (135+ runs, 0 items); Reddit refuses Workers egress.`,
  },
  {
    id: "xai",
    name: "xAI News",
    official: ["xAI"],
    type: "xai",
    config: { homepage: "https://x.ai", sitemap: "https://x.ai/sitemap.xml" },
    enabled: false,
    note: `${WORKERS_BLOCKED_NOTE} (517 runs, 0 items); x.ai sits behind a Cloudflare challenge.`,
  },
  {
    id: "ahead-of-ai",
    name: "Ahead of AI",
    type: "rss",
    config: {
      feed: "https://magazine.sebastianraschka.com/feed",
      homepage: "https://magazine.sebastianraschka.com",
      maxItems: 2,
    },
    enabled: false,
    staleAfterRuns: 672,
    note: "Disabled in 0057: 0 items in 409 runs. The feed is alive (newest post 2026-09-29, one every two to three weeks); re-enable when a post lands inside a window.",
  },
  {
    id: "arstechnica-ai",
    name: "Ars Technica AI",
    type: "rss",
    config: {
      feed: "https://feeds.arstechnica.com/arstechnica/technology-lab",
      homepage: "https://arstechnica.com/ai/",
      keywordFilter: "ai",
      maxItems: 6,
    },
    enabled: true,
    note: "arstechnica.com/ai/feed/ failed on every Worker run (517). This is the technology-lab feed, which is not AI-only, so it needs the AI title filter; check it in production.",
  },
  {
    id: "release-ollama",
    name: "Ollama releases",
    type: "githubreleases",
    family: "oss-release",
    probation: true,
    config: { repo: "ollama/ollama", project: "Ollama", maxItems: 1 },
    enabled: true,
    staleAfterRuns: 1344,
  },
  {
    id: "release-vllm",
    name: "vLLM releases",
    type: "githubreleases",
    family: "oss-release",
    probation: true,
    config: { repo: "vllm-project/vllm", project: "vLLM", maxItems: 1 },
    enabled: true,
    staleAfterRuns: 1344,
  },
  {
    id: "release-transformers",
    name: "Transformers releases",
    type: "githubreleases",
    family: "oss-release",
    probation: true,
    config: {
      repo: "huggingface/transformers",
      project: "Hugging Face Transformers",
      maxItems: 1,
    },
    enabled: true,
    staleAfterRuns: 1344,
  },
  {
    id: "release-codex",
    name: "Codex CLI releases",
    type: "githubreleases",
    family: "oss-release",
    probation: true,
    config: { repo: "openai/codex", project: "OpenAI Codex CLI", maxItems: 1 },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "hf-papers",
    name: "Hugging Face Daily Papers",
    type: "hfpapers",
    family: "hf",
    probation: true,
    config: { maxItems: PROBATION_MAX_ITEMS },
    enabled: true,
    // The list does not change on weekends: ~120 silent runs Fri to Mon.
    staleAfterRuns: 144,
  },
  {
    id: "openrouter-models",
    name: "OpenRouter new models",
    type: "openrouter",
    family: "openrouter",
    probation: true,
    config: { maxItems: PROBATION_MAX_ITEMS },
    enabled: true,
    staleAfterRuns: 672,
  },
  ...(
    [
      ["qwen", "Qwen", "Qwen"],
      ["deepseek", "deepseek-ai", "DeepSeek"],
      ["moonshotai", "moonshotai", "Moonshot AI"],
      ["zai-org", "zai-org", "Z.ai"],
      ["mistralai", "mistralai", "Mistral AI"],
    ] as const
  ).map(
    ([slug, author, label]): SourceSpec => ({
      id: `hf-models-${slug}`,
      name: `${label} models on Hugging Face`,
      type: "hfmodels",
      family: "hf-models",
      probation: true,
      config: { author, maxItems: PROBATION_MAX_ITEMS },
      enabled: true,
      staleAfterRuns: 672,
    })
  ),
  {
    id: "ai2",
    name: "Ai2 Blog",
    official: ["Ai2", "Allen Institute for AI"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://allenai.org/rss.xml",
      homepage: "https://allenai.org/blog",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
  },
  {
    id: "genk-ai",
    name: "GenK AI",
    type: "rss",
    family: "vi-press",
    probation: true,
    config: {
      feed: "https://genk.vn/rss/ai.rss",
      homepage: "https://genk.vn/ai.chn",
      sourceLang: "vi",
      timezone: "+07:00",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    note: "Second sourceLang vi row (vnexpress-tech is off), so the VI to EN translate path runs again.",
  },
];

/**
 * Migration 0064 (2026-10-16). The five `hf-models-*` org feeds stored 2
 * rows in 7 days. That day, 6 of the top 15 trending models were release
 * repos created in the previous 16 days, none was stored, and 5 came from
 * organizations no feed names. In the `hf-models` family so it counts once
 * with the org feeds; a repo an org feed already stored has the same
 * URL and ingest drops it as already stored.
 */
export const REGISTRY_0064: readonly SourceSpec[] = [
  {
    id: "hf-trending",
    name: "Hugging Face trending models",
    type: "hftrending",
    family: "hf-models",
    probation: true,
    config: { maxItems: PROBATION_MAX_ITEMS },
    enabled: true,
    staleAfterRuns: 672,
  },
];

/**
 * Migration 0096 (2026-12-12, #1332). Readers can pick News and Marketing,
 * but the feed held 8 and 12 matching stories in 30 days (2,831 stories, a
 * median of 0 a day, empty on 25 and 20 days), because no source covers AI in
 * newsrooms or in advertising. The interest rules were not the gap: they
 * missed about three titles in that window (an "Ad Run Rate", an LVMH media
 * deal). The tag rules for both topics matched none, because no story carried
 * a journalism, marketing or advertising tag. These five trade feeds were read from a plain host on 2026-12-12: HTTP 200, an RSS body, an
 * item inside 24h, and a robots.txt with no rule against `*` for the feed.
 * Their trade coverage is not all AI, so each sits behind the AI title filter
 * (the same one HN and arXiv use); the scorer still decides relevance.
 * Probation, so 2 items a run and no engagement. Two families, so a story
 * two of them cover counts once.
 *
 * Probed and left out: Poynter and Marketing Dive (0 AI titles in their last
 * 10 items), Digital Content Next and Journalist's Resource (an AI title every
 * two to four weeks), Search Engine Land, Ad Age and Axios (HTTP 403 from a
 * plain host), Adweek (1 AI title in 10), Reuters Institute and IJNet (feeds
 * that serve 2016 to 2018 items first).
 */
export const REGISTRY_0096: readonly SourceSpec[] = [
  {
    id: "niemanlab",
    name: "Nieman Lab",
    type: "rss",
    family: "journalism-press",
    probation: true,
    config: {
      feed: "https://www.niemanlab.org/feed/",
      homepage: "https://www.niemanlab.org",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "AI in newsrooms. 7 of 30 titles in the feed pass the AI filter.",
  },
  {
    id: "pressgazette",
    name: "Press Gazette",
    type: "rss",
    family: "journalism-press",
    probation: true,
    config: {
      feed: "https://pressgazette.co.uk/feed/",
      homepage: "https://pressgazette.co.uk",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Publishers, AI licensing deals and lawsuits. About one AI title in 10.",
  },
  {
    id: "digiday",
    name: "Digiday",
    type: "rss",
    family: "marketing-press",
    probation: true,
    config: {
      feed: "https://digiday.com/feed/",
      homepage: "https://digiday.com",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    note: "Agencies, publishers and ad buying. 8 of 15 titles in the feed pass the AI filter.",
  },
  {
    id: "martech",
    name: "MarTech",
    type: "rss",
    family: "marketing-press",
    probation: true,
    config: {
      feed: "https://martech.org/feed/",
      homepage: "https://martech.org",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    note: "AI in marketing software. 6 of 10 titles in the feed pass the AI filter.",
  },
  {
    id: "adexchanger",
    name: "AdExchanger",
    type: "rss",
    family: "marketing-press",
    probation: true,
    config: {
      feed: "https://www.adexchanger.com/feed/",
      homepage: "https://www.adexchanger.com",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    note: "Ad tech and AI-driven ad buying. 6 of 10 titles in the feed pass the AI filter.",
  },
];

/**
 * 0069. HN at a floor of 20, without a `query` (#873). HN Algolia requires
 * every query word, so the 0043 query (`AI OR LLM OR ...`) required the word
 * `OR` and matched nothing, and the adapter now ignores it. The popular
 * search takes every story at 20 points or more and leaves the AI filter to
 * `AI_KEYWORD_RE`.
 * Measured 2026-10-16 over 48h: 44 such stories passed the title filter and
 * 30 were already stored through the front page, so the floor adds at most
 * 14 in 48h, under one per run. A floor of 40 would have added 2.
 */
export const HN_POPULAR_SOURCE: SourceSpec = {
  id: "hn",
  name: "Hacker News",
  type: "hn",
  engagement: "reader",
  config: { popularMinPoints: 20 },
  enabled: true,
};

// Pure, so a client bundle that only imports this module for a constant
// elsewhere does not carry the registry.
export const SOURCE_REGISTRY: readonly SourceSpec[] =
  /* @__PURE__ */ mergeRegistryRows(
    REGISTRY_0027,
    [ARXIV_SOURCE],
    REGISTRY_0032,
    [CLOUDFLARE_BLOG_SOURCE],
    [HN_SCOPE_SOURCE],
    REGISTRY_0044,
    REGISTRY_0051,
    REGISTRY_0058,
    REGISTRY_0064,
    [HN_POPULAR_SOURCE],
    REGISTRY_0096
  );

export function registrySourceIds(): string[] {
  return SOURCE_REGISTRY.map((s) => s.id);
}

export function findSourceSpec(id: string): SourceSpec | undefined {
  return SOURCE_REGISTRY.find((s) => s.id === id);
}

/** `items.source_id` of an accepted user submission (`worker/submissions.ts`). */
export const USER_SOURCE_ID = "user";

function urlHost(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** The registry source whose homepage or feed host serves `url`, official
 *  sources first. Lets a user submission of a blog.cloudflare.com post
 *  stand for `cloudflare-blog`. */
export function sourceSpecForUrl(
  url: string | undefined
): SourceSpec | undefined {
  const host = urlHost(url);
  if (!host) return undefined;
  const matches = SOURCE_REGISTRY.filter(
    (spec) =>
      urlHost(spec.config.homepage) === host ||
      urlHost(spec.config.feed) === host
  );
  return matches.find((spec) => spec.official?.length) ?? matches[0];
}

/** The registry source an item stands for: its own, except a user
 *  submission, which stands for the source serving its URL (if any). */
export function effectiveSourceSpec(
  sourceId: string,
  url?: string
): SourceSpec | undefined {
  if (sourceId === USER_SOURCE_ID) return sourceSpecForUrl(url);
  return findSourceSpec(sourceId);
}

/** The official source an item comes from, if any (see `official`): its
 *  own source, or the official source serving its URL (an HN link to an
 *  OpenAI post, a user submission of a Cloudflare post). */
export function officialSourceFor(
  sourceId: string,
  url?: string
): SourceSpec | undefined {
  const own = findSourceSpec(sourceId);
  if (own?.official?.length) return own;
  const byUrl = sourceSpecForUrl(url);
  return byUrl?.official?.length ? byUrl : undefined;
}

export function staleAfterRunsFor(id: string): number {
  return findSourceSpec(id)?.staleAfterRuns ?? DEFAULT_STALE_AFTER_RUNS;
}

/** SQL string literal. Registry config never contains a quote today; this
 *  doubles them so a future feed URL with an apostrophe cannot break the
 *  generated SQL. */
function sqlText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sourceValues(spec: SourceSpec): string {
  return [
    `(${sqlText(spec.id)}, ${sqlText(spec.name)}, ${sqlText(spec.type)}, ${sqlText(
      JSON.stringify(spec.config)
    )}, ${spec.enabled ? 1 : 0})`,
  ].join("");
}

function sourceSeedRowsSql(
  specs: readonly SourceSpec[] = SOURCE_REGISTRY
): string {
  return specs.map(sourceValues).join(",\n  ");
}

/**
 * The runtime seed.
 *
 * `ON CONFLICT DO UPDATE` on name/type/config (never `enabled`) is the whole
 * reason the registry can be authoritative — see the ownership rules at the
 * top of this file. `INSERT OR IGNORE`, which this replaced, would have left
 * a corrected feed URL stranded on whatever the row already held, i.e. the
 * drift this file exists to remove.
 */
export function buildSourceSeedSql(): string {
  return `INSERT INTO sources (id, name, type, config, enabled) VALUES
  ${sourceSeedRowsSql()}
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  type = excluded.type,
  config = excluded.config`;
}

export interface SourceMigrationOptions {
  /** e.g. "0027_source_registry.sql" — written into the generated header. */
  fileName: string;
}

/**
 * Narrative header for the generated migration. It lives HERE, not in
 * `scripts/gen-source-migration.ts`, because the test that proves the
 * checked-in file matches the registry must compare against a single owner —
 * if the prose lived in the script, editing the script could silently change
 * the migration body and the byte-equality test would still pass.
 */
export const SOURCE_MIGRATION_COMMENTS: string[] = [
  "Declarative source registry (#230). This file is GENERATED from",
  "apps/web/worker/sources/catalog.ts — the same list that produces the",
  "pre-migration runtime seed in worker/sources/seed.ts, so ingest can still",
  "seed before wrangler d1 migrations apply and the two can no longer",
  "disagree (a test asserts it).",
  "",
  "Adds the Vietnamese-native source (the source_lang metadata lives in the",
  "row config, not in this column) and four AI newsrooms.",
  "",
  "Evaluated and NOT added, with the reasons recorded in the catalog:",
  "  arXiv          export.arxiv.org/robots.txt is Disallow-all and",
  "                 arxiv.org/robots.txt lists Disallow: /api, so the sortable",
  "                 Atom API is out; the one allowed surface (rss.arxiv.org,",
  "                 no robots.txt) was serving an empty channel because it",
  "                 declares skipDays for Sat/Sun, so it could not be",
  "                 verified live.",
  "  VentureBeat    429 on bot fetches (already noted in 0022).",
  "  Engadget       HTTP 202 challenge instead of the feed.",
  "  ZDNet          its 'AI topic' RSS redirects to general tech news.",
  "  Tuoi Tre cong-nghe  pubDate carries no timezone, so every item would",
  "                 land ~7h in the future and sort above fresh stories.",
  "  cafebiz.vn / techrum.vn / zingnews.vn   404 / 404 / 403.",
  "",
  "This is INSERT OR IGNORE with no conflict clause: it only ever creates a",
  "row that does not exist yet. The runtime seed's upsert is the thing that",
  "keeps an existing row's name/type/config current, and it deliberately does",
  "not touch the enabled flag, so an operator who switched a source off keeps",
  "it off across every deploy.",
];

/** Header + body of the generated migration. The header is fixed so the
 *  checked-in file can be diffed byte-for-byte against this output by
 *  `worker/__tests__/source-catalog.test.ts`. */
export function buildSourceMigrationSql(
  options: SourceMigrationOptions
): string {
  const comments = SOURCE_MIGRATION_COMMENTS.map((line) => `-- ${line}\n`).join(
    ""
  );
  // NOTE: no backticks anywhere inside this template literal — they would
  // terminate it. Identifiers are written bare in the generated SQL comments.
  return `-- GENERATED FILE (${options.fileName}) — DO NOT EDIT BY HAND.
-- Regenerate with: pnpm --filter @aidr/web run gen:source-migration
--
-- Source of truth: apps/web/worker/sources/catalog.ts (SOURCE_REGISTRY).
-- The same list produces the runtime seed in worker/sources/seed.ts, so the
-- migration and the pre-migration seed can no longer disagree.
${comments}--
INSERT OR IGNORE INTO sources (id, name, type, config, enabled) VALUES
  ${sourceSeedRowsSql(REGISTRY_0027)};
`;
}

/** Parse the `(id, name, type, config, enabled)` tuples out of a generated
 *  or hand-written source INSERT so a test can compare it against the
 *  registry without a SQL engine. */
export function parseSourceInsertRows(sql: string): SourceSpec[] {
  const rows: SourceSpec[] = [];
  const pattern =
    /\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*(\d+)\s*\)/g;
  let match: RegExpExecArray | null = pattern.exec(sql);
  while (match !== null) {
    const unquote = (raw: string) => raw.replace(/''/g, "'");
    let config: Record<string, unknown>;
    try {
      config = JSON.parse(unquote(match[4])) as Record<string, unknown>;
    } catch {
      config = {};
    }
    rows.push({
      id: unquote(match[1]),
      name: unquote(match[2]),
      type: unquote(match[3]) as SourceType,
      config,
      enabled: match[5] === "1",
    });
    match = pattern.exec(sql);
  }
  return rows;
}
