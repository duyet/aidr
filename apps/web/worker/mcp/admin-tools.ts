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
  {
    name: "propose_fix",
    description:
      "Review agent: store one proposed fix for the run. Nothing on the site changes. kind summary_fix rewrites one story's English summary or Vietnamese title or summary (item_id, field en.summary | vi.title | vi.summary, text) and must pass the pipeline's own checks, else it is stored as rejected and the call fails with the reasons. kind rank_feedback records that story_id should rank above or below other_id, or was missed by the edition (relation missed); it is data for ranking evaluation and never changes a rank. Proposing the same target again in a run replaces the earlier proposal.",
    inputSchema: {
      type: "object",
      properties: {
        run_id: { type: "string" },
        kind: { type: "string", enum: ["summary_fix", "rank_feedback"] },
        reason: { type: "string", maxLength: 500 },
        item_id: { type: "string" },
        field: {
          type: "string",
          enum: ["en.summary", "vi.title", "vi.summary"],
        },
        text: { type: "string", maxLength: 1000 },
        story_id: { type: "string" },
        relation: { type: "string", enum: ["above", "below", "missed"] },
        other_id: { type: "string" },
      },
      required: ["kind", "reason"],
    },
  },
  {
    name: "apply_fix",
    description:
      "Review agent: apply one proposed content fix (id from propose_fix). Refused unless the run was started in apply mode, the kind is in the Worker var CLAUDE_AGENT_AUTO_APPLY, fewer than 10 fixes were applied in the last 24 hours, and the content still equals what it was at proposal time. Records the old text so undo_fix can restore it.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "number" }, run_id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "undo_fix",
    description:
      "Owner only: restore the text an applied fix replaced. Refused when the content changed after the fix.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "number" } },
      required: ["id"],
    },
  },
  {
    name: "start_agent_run",
    description:
      "Review agent runner: open or reopen a run (run_id, day YYYY-MM-DD, mode propose | apply, model). Returns the kinds the run may apply and the daily cap.",
    inputSchema: {
      type: "object",
      properties: {
        run_id: { type: "string" },
        day: { type: "string" },
        mode: { type: "string", enum: ["propose", "apply"] },
        model: { type: "string" },
      },
      required: ["run_id", "day", "mode"],
    },
  },
  {
    name: "finish_agent_run",
    description:
      "Review agent runner: close a run with its status, the SDK outcome, the report text, turns, tokens and cost. Returns the run's fix counts by status.",
    inputSchema: {
      type: "object",
      properties: {
        run_id: { type: "string" },
        status: { type: "string", enum: ["done", "failed"] },
        outcome: { type: "string" },
        report: { type: "string" },
        turns: { type: "number" },
        input_tokens: { type: "number" },
        output_tokens: { type: "number" },
        cost_usd: { type: "number" },
      },
      required: ["run_id", "status"],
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
