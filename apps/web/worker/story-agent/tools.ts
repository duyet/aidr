import { type DbReader, readSession } from "../../src/lib/db.js";
import type { PublicReadSearchResult } from "../../src/lib/public-read-results.js";
import type { Lang } from "../../src/lib/types.js";
import { searchFirecrawlWeb } from "../freshness/providers.js";
import { runPublicReadTool } from "../mcp/public-tools.js";
import { semanticSearchIds } from "../semantic/search.js";
import { reserveUsage } from "../semantic/usage.js";
import type { Env } from "../types.js";
import type { AgentConfig } from "./config.js";
import type { AgentSource } from "./store.js";

const RESULTS_MAX = 6;
export const QUERY_MAX_CHARS = 120;

export interface ToolContext {
  env: Env;
  config: AgentConfig;
  userId: string;
  lang: Lang;
  /** The story being asked about, left out of the archive results. */
  storyId: string;
}

export interface Finding extends Omit<AgentSource, "n"> {
  text: string;
  date: string | null;
}

type ToolResult = { found: Finding[] } | { unavailable: string };

/**
 * What the model may ask for. A tool takes one search text and returns
 * findings. It must stay read-only: story and web text can carry instructions
 * aimed at the model, and nothing it can call may write, send or fetch an
 * address the model chose. To add one, add an entry to AGENT_TOOLS. It takes
 * its own daily cap before it calls anything paid.
 */
export interface AgentTool {
  name: string;
  use: string;
  offered(ctx: ToolContext): boolean;
  run(ctx: ToolContext, query: string): Promise<ToolResult>;
}

async function searchArchive(
  reader: DbReader,
  ctx: ToolContext,
  q: string,
  byMeaning: boolean
): Promise<Finding[]> {
  const result = await runPublicReadTool(
    reader,
    "search_news",
    { lang: ctx.lang, q },
    byMeaning
      ? (text) => semanticSearchIds(ctx.env, text, `agent:${ctx.userId}`)
      : undefined
  );
  if (!result.ok) return [];
  return (result.value as PublicReadSearchResult).days
    .flatMap((day) => day.items.map((item) => ({ day: day.date, item })))
    .filter(({ item }) => item.id !== ctx.storyId)
    .slice(0, RESULTS_MAX)
    .map(({ day, item }) => {
      const vi = ctx.lang === "vi";
      return {
        kind: "archive" as const,
        title: (vi && item.title_vi) || item.title,
        url: item.permalink,
        text: (vi && item.summary_vi) || item.summary || "",
        date: day,
      };
    });
}

const archive: AgentTool = {
  name: "search_archive",
  use: "earlier AI;DR stories. Best with one name or product, 1 to 3 words",
  offered: () => true,
  async run(ctx, query) {
    const reader = readSession(ctx.env.DB);
    const found = await searchArchive(reader, ctx, query, true);
    if (found.length > 0) return { found };
    // Without search by meaning a phrase must match word for word, so a
    // several-word search that found nothing is tried on its longest word.
    const word = query.split(" ").sort((a, b) => b.length - a.length)[0];
    if (word === query || word.length < 3) return { found };
    return { found: await searchArchive(reader, ctx, word, false) };
  },
};

const web: AgentTool = {
  name: "search_web",
  use: "the web, for what the story and the archive do not say",
  offered: (ctx) =>
    Boolean(ctx.env.FIRECRAWL_API_KEY) && ctx.config.webDaily > 0,
  async run(ctx, query) {
    const allowed = await reserveUsage(
      ctx.env.DB,
      "agent_web",
      1,
      ctx.config.webDaily,
      Date.now()
    );
    if (!allowed) return { unavailable: "today's web searches are used up" };
    const pages = await searchFirecrawlWeb(
      query,
      ctx.env.FIRECRAWL_API_KEY ?? ""
    );
    return {
      found: pages.slice(0, RESULTS_MAX).map((page) => ({
        kind: "web" as const,
        title: page.title,
        url: page.url,
        text: page.snippet,
        date: page.date,
      })),
    };
  },
};

export const AGENT_TOOLS: readonly AgentTool[] = [archive, web];
