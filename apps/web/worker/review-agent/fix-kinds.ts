/**
 * The review agent's fix kinds (ALGORITHM.md "Review agent"). Each kind parses
 * its tool arguments, reads what it would change, and runs the checks the
 * pipeline already applies to that text. A content kind names the one row and
 * the columns it changes (its slot); the engine in `actions.ts` applies and
 * undoes every content kind the same way, by compare-and-swap on those
 * columns. A data kind is stored for evaluation and never applied.
 */
import { looksVietnamese } from "../../src/lib/display-title.js";
import type { HandlerError } from "../admin/handlers/common.js";
import { enSummaryIssues, enSummarySql } from "../en-summary.js";
import { draftIssuesByCheck } from "../translation-draft-check.js";
import { loadActiveRules } from "../translation-knowledge.js";
import type { Env } from "../types.js";

export type Lang = "en" | "vi";
export type ColumnValue = string | number | null;
export type Columns = Record<string, ColumnValue>;

/** The row and columns a content fix changes. Names come from this file only, never from input. */
export interface Slot {
  table: "items" | "translations";
  key: Columns;
  columns: readonly string[];
}

export interface PreparedFix {
  target: string;
  lang: Lang | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  /** Check failures: a fix with any is stored as rejected. */
  issues: string[];
}

interface FixKindSpec {
  effect: "content" | "data";
  prepare(
    env: Env,
    args: Record<string, unknown>
  ): Promise<PreparedFix | HandlerError>;
  /** The slot a stored content target names. */
  slot?(target: string): Slot | null;
}

const TEXT_MAX = 1_000;

const SUMMARY_FIELDS = {
  "en.summary": {
    lang: "en",
    table: "items",
    columns: ["summary_en", "summary_en_revision"],
  },
  "vi.title": { lang: "vi", table: "translations", columns: ["title"] },
  "vi.summary": { lang: "vi", table: "translations", columns: ["summary"] },
} as const satisfies Record<
  string,
  { lang: Lang; table: Slot["table"]; columns: readonly string[] }
>;

type SummaryField = keyof typeof SUMMARY_FIELDS;

function isSummaryField(value: unknown): value is SummaryField {
  return typeof value === "string" && Object.hasOwn(SUMMARY_FIELDS, value);
}

function summarySlot(itemId: string, field: SummaryField): Slot {
  const spec = SUMMARY_FIELDS[field];
  return {
    table: spec.table,
    key:
      spec.table === "items" ? { id: itemId } : { item_id: itemId, lang: "vi" },
    columns: spec.columns,
  };
}

interface StoryRow {
  title: string;
  summary: string | null;
  source_lang: string;
  status: string;
  source_revision: number;
  summary_en: string | null;
  summary_en_revision: number | null;
  en_card: string | null;
  en_current: number;
  vi_row: string | null;
  vi_title: string | null;
  vi_summary: string | null;
}

async function readStory(env: Env, itemId: string) {
  return env.DB.prepare(
    `SELECT i.title, i.summary, i.source_lang, i.status, i.source_revision,
            i.summary_en, i.summary_en_revision, ${enSummarySql("i")} AS en_card,
            CASE WHEN i.summary_en IS NOT NULL AND i.summary_en != ''
                  AND i.summary_en_revision = i.source_revision THEN 1 ELSE 0 END AS en_current,
            t.item_id AS vi_row, t.title AS vi_title, t.summary AS vi_summary
     FROM items i
     LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
     WHERE i.id = ?`
  )
    .bind(itemId)
    .first<StoryRow>();
}

const ID_PREFIX_RE = /^[0-9a-f]{8,64}$/;

/** A story id or a unique prefix of 8 or more characters, as the read tools print it. */
async function resolveStoryId(
  env: Env,
  value: unknown,
  name: string
): Promise<string | HandlerError> {
  if (typeof value !== "string" || !ID_PREFIX_RE.test(value)) {
    return {
      error: `${name}: a story id or its first 8 or more characters`,
      status: 400,
    };
  }
  const { results } = await env.DB.prepare(
    "SELECT id FROM items WHERE id >= ? AND id < ? LIMIT 2"
  )
    .bind(value, `${value}g`)
    .all<{ id: string }>();
  if (!results?.length) return { error: `${name}: no such story`, status: 404 };
  if (results.length > 1)
    return { error: `${name}: ambiguous id prefix`, status: 400 };
  return results[0].id;
}

function text(value: unknown, name: string): string | HandlerError {
  if (typeof value !== "string" || !value.trim()) {
    return { error: `${name} is required`, status: 400 };
  }
  if (value.length > TEXT_MAX) {
    return { error: `${name}: at most ${TEXT_MAX} characters`, status: 400 };
  }
  return value.trim();
}

const summaryFix: FixKindSpec = {
  effect: "content",
  async prepare(env, args) {
    const itemId = await resolveStoryId(env, args.item_id, "item_id");
    if (typeof itemId !== "string") return itemId;
    if (!isSummaryField(args.field)) {
      return {
        error: `field: one of ${Object.keys(SUMMARY_FIELDS).join(", ")}`,
        status: 400,
      };
    }
    const field = args.field;
    const after = text(args.text, "text");
    if (typeof after !== "string") return after;
    const row = await readStory(env, itemId);
    if (!row) return { error: "story not found", status: 404 };
    if (row.status !== "published") {
      return { error: "story is not published", status: 409 };
    }
    if (row.source_lang !== "en") {
      return {
        error: "only English-source stories can be fixed for now",
        status: 400,
      };
    }
    const target = `${itemId}:${field}`;
    if (field === "en.summary") {
      const issues = enSummaryIssues(row.summary ?? "", after, row.title);
      if (after === row.en_card) issues.push("same as the current text");
      return {
        target,
        lang: "en",
        before: {
          summary_en: row.summary_en,
          summary_en_revision: row.summary_en_revision,
        },
        after: { summary_en: after, summary_en_revision: row.source_revision },
        issues,
      };
    }
    if (!row.vi_row) {
      return { error: "story has no Vietnamese translation", status: 409 };
    }
    const column = field === "vi.title" ? "title" : "summary";
    const current = field === "vi.title" ? row.vi_title : row.vi_summary;
    const candidate = {
      title: field === "vi.title" ? after : (row.vi_title ?? ""),
      summary: field === "vi.summary" ? after : (row.vi_summary ?? ""),
    };
    const source = { title: row.title, summary: row.en_card ?? "" };
    const issues = Object.values(
      draftIssuesByCheck(
        source,
        candidate,
        await loadActiveRules(env),
        !source.summary,
        { cardBudget: true, sourceIsCardSummary: row.en_current === 1 }
      )
    ).flat();
    if (!looksVietnamese(after)) issues.unshift("not Vietnamese");
    if (after === current) issues.push("same as the current text");
    return {
      target,
      lang: "vi",
      before: { [column]: current },
      after: { [column]: after },
      issues,
    };
  },
  slot(target) {
    const at = target.lastIndexOf(":");
    const field = target.slice(at + 1);
    return at > 0 && isSummaryField(field)
      ? summarySlot(target.slice(0, at), field)
      : null;
  },
};

const RANK_RELATIONS = ["above", "below", "missed"] as const;
type RankRelation = (typeof RANK_RELATIONS)[number];

async function publishedRank(env: Env, id: string) {
  return env.DB.prepare(
    "SELECT rank_score FROM items WHERE id = ? AND status = 'published'"
  )
    .bind(id)
    .first<{ rank_score: number }>();
}

/**
 * The agent's judgment that a story should rank above or below another, or
 * was missed by the edition. Data for evaluating ranking changes (#918,
 * #919); it never changes a rank. "before" keeps both scores at the time.
 */
const rankFeedback: FixKindSpec = {
  effect: "data",
  async prepare(env, args) {
    const storyId = await resolveStoryId(env, args.story_id, "story_id");
    if (typeof storyId !== "string") return storyId;
    const relation = args.relation;
    if (!RANK_RELATIONS.includes(relation as RankRelation)) {
      return { error: "relation: above, below or missed", status: 400 };
    }
    const otherId =
      relation === "missed"
        ? null
        : await resolveStoryId(env, args.other_id, "other_id");
    if (otherId !== null && typeof otherId !== "string") return otherId;
    if (otherId === storyId) {
      return { error: "other_id must name another story", status: 400 };
    }
    const story = await publishedRank(env, storyId);
    if (!story)
      return { error: "story not found or not published", status: 404 };
    const other = otherId ? await publishedRank(env, otherId) : null;
    if (otherId && !other) {
      return { error: "other story not found or not published", status: 404 };
    }
    return {
      target: `${storyId}:${relation}:${otherId ?? ""}`,
      lang: null,
      before: {
        story_rank: story.rank_score,
        other_rank: other?.rank_score ?? null,
      },
      after: { story_id: storyId, relation, other_id: otherId },
      issues: [],
    };
  },
};

export const FIX_KINDS = {
  summary_fix: summaryFix,
  rank_feedback: rankFeedback,
} as const satisfies Record<string, FixKindSpec>;

export type FixKind = keyof typeof FIX_KINDS;

export function isFixKind(value: unknown): value is FixKind {
  return typeof value === "string" && Object.hasOwn(FIX_KINDS, value);
}

/** Content kinds the Worker var CLAUDE_AGENT_AUTO_APPLY lets a run apply. */
export function autoApplyKinds(
  env: Pick<Env, "CLAUDE_AGENT_AUTO_APPLY">
): FixKind[] {
  return (env.CLAUDE_AGENT_AUTO_APPLY ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(
      (s): s is FixKind => isFixKind(s) && FIX_KINDS[s].effect === "content"
    );
}

function keyWhere(slot: Slot): { sql: string; args: ColumnValue[] } {
  const keys = Object.entries(slot.key);
  return {
    sql: keys.map(([k]) => `${k} = ?`).join(" AND "),
    args: keys.map(([, v]) => v),
  };
}

function columnArgs(
  slot: Slot,
  values: Record<string, unknown>
): ColumnValue[] {
  return slot.columns.map((c) => {
    const v = values[c];
    return typeof v === "string" || typeof v === "number" ? v : null;
  });
}

/** SQL that is true while the slot holds `values`. */
export function slotMatches(
  slot: Slot,
  values: Record<string, unknown>
): { sql: string; args: ColumnValue[] } {
  const key = keyWhere(slot);
  return {
    sql: `EXISTS (SELECT 1 FROM ${slot.table} WHERE ${key.sql} AND ${slot.columns
      .map((c) => `${c} IS ?`)
      .join(" AND ")})`,
    args: [...key.args, ...columnArgs(slot, values)],
  };
}

/** UPDATE that moves the slot from `from` to `to` only while `guardSql` holds. */
export function slotSwap(
  slot: Slot,
  from: Record<string, unknown>,
  to: Record<string, unknown>,
  guard: { sql: string; args: ColumnValue[] }
): { sql: string; args: ColumnValue[] } {
  const key = keyWhere(slot);
  return {
    sql: `UPDATE ${slot.table} SET ${slot.columns.map((c) => `${c} = ?`).join(", ")}
          WHERE ${key.sql} AND ${slot.columns.map((c) => `${c} IS ?`).join(" AND ")}
            AND ${guard.sql}`,
    args: [
      ...columnArgs(slot, to),
      ...key.args,
      ...columnArgs(slot, from),
      ...guard.args,
    ],
  };
}
