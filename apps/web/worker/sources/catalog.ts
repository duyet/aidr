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
  | "deepseek"
  | "thinkingmachines"
  | "bfl"
  | "push";

export interface SourceSpec {
  id: string;
  name: string;
  type: SourceType;
  config: Record<string, unknown>;
  enabled: boolean;
  staleAfterRuns?: number;
  family?: string;
  engagement?: "reader" | "none";
  official?: readonly string[];
  note?: string;
  probation?: true;
}

export const PROBATION_MAX_ITEMS = 2;

export const DEFAULT_STALE_AFTER_RUNS = 336;

export const FETCH_FAILED_ALERT_RUNS = 48;

export const ARXIV_NOT_ADDED_REASON = `arXiv was left out of the 0027 registry: export.arxiv.org/robots.txt is Disallow-all and
arxiv.org/robots.txt lists Disallow: /api, so the sortable Atom API cannot be
used; and the one allowed surface (rss.arxiv.org, which has no robots.txt)
was serving an empty channel because it declares skipDays for Saturday and
Sunday, so it could not be verified live. ARXIV_SOURCE added it later from
rss.arxiv.org.`;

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
    note: "No official RSS. The adapter reads /news and the engineering listing, whose Claude product posts live under /research.",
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
      sourceLang: "vi",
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

export const ARXIV_SOURCE: SourceSpec = {
  id: "arxiv-research",
  name: "arXiv cs.AI / cs.LG / cs.CL",
  type: "rss",
  config: {
    feed: "https://rss.arxiv.org/rss/cs.AI+cs.LG+cs.CL",
    homepage: "https://arxiv.org/list/cs.AI/recent",
    keywordFilter: "ai",
    maxItems: 6,
  },
  enabled: true,
  staleAfterRuns: 144,
};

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
  staleAfterRuns: 672,
};

export function mergeRegistryRows(
  ...layers: readonly (readonly SourceSpec[])[]
): SourceSpec[] {
  const byId = new Map<string, SourceSpec>();
  for (const spec of layers.flat()) byId.set(spec.id, spec);
  return [...byId.values()];
}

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

/** Lab posts the announcement step can attach to a model. Each feed was read
 *  on 2026-12-18 and returned model names, not a company homepage. */
export const REGISTRY_0117: readonly SourceSpec[] = [
  {
    id: "qwen-blog",
    name: "Qwen blog",
    official: ["Qwen"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://qwenlm.github.io/blog/index.xml",
      homepage: "https://qwenlm.github.io/blog/",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Official model posts (Qwen3Guard, Qwen-Image, Qwen-MT). The host is already an official Qwen host, so a title that names a model can become its announcement picture.",
  },
  {
    id: "stability-ai",
    name: "Stability AI",
    official: ["Stability AI", "Stability"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://stability.ai/news-updates?format=rss",
      homepage: "https://stability.ai/news",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Official posts. The feed named Stable Audio 3.0 and Signature Models.",
  },
  {
    id: "cohere-changelog",
    name: "Cohere release notes",
    official: ["Cohere"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://docs.cohere.com/changelog.rss",
      homepage: "https://docs.cohere.com/changelog",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Model releases on the docs host (Parse, Transcribe, Embed, Rerank). docs.cohere.com is a cohere.com host, so the post can be the announcement.",
  },
  {
    id: "replicate-blog",
    name: "Replicate blog",
    type: "rss",
    probation: true,
    config: {
      feed: "https://replicate.com/blog/rss",
      homepage: "https://replicate.com/blog",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Guides to other labs' models (MiniMax, FLUX, Kling, Seedance), so this row is not official. A post still joins a model's pictures when its title names that model.",
  },
];

/** Lab announcement surfaces checked on 2026-12-25. Gemini's product feed
 *  carries model posts the Google AI feed does not. DeepSeek publishes dated
 *  model releases on its docs changelog and has no RSS. */
export const REGISTRY_0122: readonly SourceSpec[] = [
  {
    id: "gemini",
    name: "Gemini",
    official: ["Google"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://blog.google/products-and-platforms/products/gemini/rss/",
      homepage: "https://blog.google",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "13 of 20 item URLs on 2026-12-25 were absent from the Google AI feed, including Gemini Helium and Gemini Decision. The feed also carries tips, so the probation cap stays at 2.",
  },
  {
    id: "deepseek-updates",
    name: "DeepSeek changelog",
    official: ["DeepSeek"],
    type: "deepseek",
    config: {
      homepage: "https://api-docs.deepseek.com/updates",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "No RSS. robots.txt allows /. Each dated heading is a model or API release. Not on probation: an official row with no feed URL cannot be.",
  },
  {
    id: "ibm-research",
    name: "IBM Research",
    official: ["IBM"],
    type: "rss",
    probation: true,
    config: {
      feed: "https://research.ibm.com/rss",
      homepage: "https://research.ibm.com",
      keywordFilter: "ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "Official research posts, including Granite. The feed also carries quantum and hardware notes, so the AI title filter stays on. Checked 2026-12-25.",
  },
  {
    id: "thinking-machines",
    name: "Thinking Machines",
    official: ["Thinking Machines"],
    type: "thinkingmachines",
    config: {
      homepage: "https://thinkingmachines.ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "No RSS. The blog list has a datetime on each post. The sitemap lastmod is the same day for every URL, so it is not a publish date.",
  },
  {
    id: "bfl",
    name: "Black Forest Labs",
    official: ["Black Forest Labs"],
    type: "bfl",
    config: {
      homepage: "https://bfl.ai",
      maxItems: PROBATION_MAX_ITEMS,
    },
    enabled: true,
    staleAfterRuns: 672,
    note: "No RSS. robots.txt allows /blog. Each card is a FLUX post with a datetime. Sitemap lastmod is not used.",
  },
];

export const HN_POPULAR_SOURCE: SourceSpec = {
  id: "hn",
  name: "Hacker News",
  type: "hn",
  engagement: "reader",
  config: { popularMinPoints: 20 },
  enabled: true,
};

export const SOURCE_REGISTRY: readonly SourceSpec[] = mergeRegistryRows(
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
  REGISTRY_0096,
  REGISTRY_0117,
  REGISTRY_0122
);

export function registrySourceIds(): string[] {
  return SOURCE_REGISTRY.map((s) => s.id);
}

export function findSourceSpec(id: string): SourceSpec | undefined {
  return SOURCE_REGISTRY.find((s) => s.id === id);
}

export const USER_SOURCE_ID = "user";

function urlHost(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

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

export function effectiveSourceSpec(
  sourceId: string,
  url?: string
): SourceSpec | undefined {
  if (sourceId === USER_SOURCE_ID) return sourceSpecForUrl(url);
  return findSourceSpec(sourceId);
}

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

export function buildSourceSeedSql(): string {
  return `INSERT INTO sources (id, name, type, config, enabled) VALUES
  ${sourceSeedRowsSql()}
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  type = excluded.type,
  config = excluded.config
WHERE sources.name IS NOT excluded.name
  OR sources.type IS NOT excluded.type
  OR sources.config IS NOT excluded.config`;
}

export interface SourceMigrationOptions {
  fileName: string;
}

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

export function buildSourceMigrationSql(
  options: SourceMigrationOptions
): string {
  const comments = SOURCE_MIGRATION_COMMENTS.map((line) => `-- ${line}\n`).join(
    ""
  );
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
