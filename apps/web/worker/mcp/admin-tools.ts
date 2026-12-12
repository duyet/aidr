// Pure data, so src/lib/agent-discovery.ts (the server card) can name operator tools without importing
// worker/admin/handlers/* (which pulls worker/llm.js and cloudflare:workers).
// Every tool here is admin-only; never merge it with the public registry (src/lib/public-read-tools.ts)
// and filter at runtime.
import { PIPELINE_STEPS } from "../ingest/mode.js";

const ITEM_SCHEMA = {
  type: "object",
  properties: {
    url: { type: "string" },
    title: { type: "string" },
    summary: { type: "string" },
    source_id: { type: "string" },
    published_at: {
      type: "number",
      description: "Epoch milliseconds. Defaults to now if omitted.",
    },
    points: { type: "number" },
    comments: { type: "number" },
    category: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    title_vi: { type: "string" },
    summary_vi: { type: "string" },
    relevance: { type: "number" },
    importance: { type: "number" },
    quality: { type: "number" },
    source_lang: { type: "string", enum: ["en", "vi"] },
  },
  required: ["url", "title"],
} as const;

export const ADMIN_MCP_TOOLS = [
  {
    name: "push_items",
    description:
      "Push one or more news items into the feed. Accepts a single item or an array of items.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          anyOf: [ITEM_SCHEMA, { type: "array", items: ITEM_SCHEMA }],
        },
      },
      required: ["items"],
    },
  },
  {
    name: "list_sources",
    description: "List all configured news sources.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "upsert_source",
    description:
      "Create or update a news source. type must be a registered adapter type or 'push'.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        type: { type: "string" },
        config: { type: "object" },
        enabled: { type: "boolean" },
      },
      required: ["id", "name", "type"],
    },
  },
  {
    name: "delete_source",
    description: "Delete a news source by id.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "trigger_ingest",
    description:
      "Trigger a new news ingestion workflow run. dryRun sends no email or Telegram and only previews the TL;DR; steps runs just those steps (a rerun).",
    inputSchema: {
      type: "object",
      properties: {
        force: {
          type: "boolean",
          description: "Bypass the 25-minute 'ran recently' gate.",
        },
        dryRun: {
          type: "boolean",
          description:
            "No email, Telegram or owner alert; TL;DR is previewed, not written. Items are still written to D1.",
        },
        steps: {
          type: "array",
          items: { type: "string", enum: PIPELINE_STEPS },
          description: "Run only these steps; others are recorded as skipped.",
        },
      },
    },
  },
  {
    name: "get_status",
    description:
      "Get the last 10 workflow runs and item counts grouped by status.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_diagnostics",
    description:
      "Read-only: verdicts on ingest freshness, the last run, traffic against its 7-day baseline, stuck backfill rows and open alerts, with the recent runs, 48h alert history, source streaks and hourly traffic behind them.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "preview_ranking",
    description:
      "Read-only: current top published items (last 24h) with their rank score inputs.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", minimum: 1, maximum: 100 } },
    },
  },
  {
    name: "preview_tldr",
    description:
      "Generate the TL;DR from current data and return the en/vi bullets. Does not write the live edition and sends nothing; LLM calls are logged.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "set_day_video",
    description:
      'Set the YouTube media on the day archive page /date/YYYY-MM-DD: `video` (16:9, shown on desktop) and/or `short` (9:16 Short, shown on mobile). Each accepts a youtu.be / watch / shorts / embed URL or an 11-character id; null or "" clears that field, an omitted field is kept. `lang` ("en" default, or "vi") picks which language page gets it; the two never fall back to each other. At least one id must remain set across both languages.',
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Asia/Ho_Chi_Minh day, YYYY-MM-DD.",
        },
        lang: { type: "string", enum: ["en", "vi"] },
        video: { type: ["string", "null"] },
        short: { type: ["string", "null"] },
        title: { type: ["string", "null"] },
      },
      required: ["date"],
    },
  },
  {
    name: "delete_day_video",
    description:
      "Remove the video and the Short from a day archive page. With `lang` only that language's media is removed; without it the whole row (both languages) goes.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Asia/Ho_Chi_Minh day, YYYY-MM-DD.",
        },
        lang: { type: "string", enum: ["en", "vi"] },
      },
      required: ["date"],
    },
  },
  {
    name: "send_day_video_telegram",
    description:
      "Post the day's stored 16:9 YouTube video for `lang` to Telegram (thumbnail, title, YouTube and day page buttons). Sends to `chat_id` when given, else the language's configured channel. Fails with 404 when that language has no video; the other language's is never used. This sends a real Telegram message.",
    inputSchema: {
      type: "object",
      properties: {
        date: {
          type: "string",
          description: "Asia/Ho_Chi_Minh day, YYYY-MM-DD.",
        },
        lang: { type: "string", enum: ["en", "vi"] },
        chat_id: { type: "string" },
      },
      required: ["date", "lang"],
    },
  },
  {
    name: "list_reader_reports",
    description:
      "Read-only: reports from readers of the iPhone app and the website in the last `days` (default 7, at most 90), newest first, grouped by story, target, language, length and status. Each group has the number of distinct reporters, the reasons, the row ids for decide_reader_reports, the story's title and link, and for feedback the newest three notes. `target` is summary, translation, picture, video, link, explain or feedback; `status` is new, acted, escalated, filed or dismissed.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", minimum: 1, maximum: 90 },
        target: {
          type: "string",
          enum: [
            "summary",
            "translation",
            "picture",
            "video",
            "link",
            "explain",
            "feedback",
          ],
        },
        status: {
          type: "string",
          enum: ["new", "acted", "escalated", "filed", "dismissed"],
        },
      },
    },
  },
  {
    name: "decide_reader_reports",
    description:
      "Marks reader reports (row ids from list_reader_reports) acted, dismissed or filed. A filed report needs the GitHub issue number.",
    inputSchema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "number" },
          minItems: 1,
          maxItems: 200,
        },
        status: { type: "string", enum: ["acted", "dismissed", "filed"] },
        issue: { type: "number" },
      },
      required: ["ids", "status"],
    },
  },
] as const;

export type AdminMcpToolName = (typeof ADMIN_MCP_TOOLS)[number]["name"];

export const ADMIN_MCP_TOOL_NAMES: readonly AdminMcpToolName[] =
  ADMIN_MCP_TOOLS.map((tool) => tool.name);

const ADMIN_TOOL_NAMES = new Set<string>(ADMIN_MCP_TOOL_NAMES);

export function isAdminMcpToolName(name: string): name is AdminMcpToolName {
  return ADMIN_TOOL_NAMES.has(name);
}
