import { parseStoredBullets } from "../../src/lib/tldr-bullets.js";
import type { Lang, StoryCardText, TldrBullet } from "../../src/lib/types.js";
import { type IngestContext, LLM_STEP } from "../ingest/context.js";
import { skipUnselectedStep } from "../ingest/mode.js";
import { callAnyrouter } from "../llm/call.js";
import { parseJson } from "../llm/json.js";
import {
  TRANSLATE_FIRST_TOKEN_MS,
  TRANSLATE_SLICE_MAX_MS,
} from "../llm/timeouts.js";
import { sentSource } from "../llm/translate.js";
import type { AnyrouterCallResult } from "../llm/types.js";
import { recordStep } from "../run-stats.js";
import { sanitizeError } from "../telemetry-safe.js";
import { loadActiveRules, viSystemPrompt } from "../translation-knowledge.js";
import type { Env } from "../types.js";
import { llmStep } from "../workflow-step.js";
import {
  CARD_LANGS,
  type CardVerdict,
  cardVerdict,
  parseCardAnswers,
} from "./parse.js";
import {
  CARDS_SYSTEM,
  CARDS_SYSTEM_VI,
  type CardPromptItem,
  cardFix,
  cardsPrompt,
  STORY_CARDS_PROMPT_VERSION,
} from "./prompt.js";

/** 16 stories in batches of 4: at most 4 calls a run. */
const MAX_STORIES = 16;
const BATCH_SIZE = 4;
/** Under an hour, so a run a few seconds early does not wait for the next one. */
export const STORY_CARDS_RETRY_MS = 55 * 60 * 1000;
export const STORY_CARDS_MAX_ATTEMPTS = 3;
const SOURCE_PROMPT_MAX = 1200;
const QUOTES_MAX = 4;
const QUOTE_PROMPT_MAX = 240;
const BUDGET_MS = 120_000;
const CALL_MIN_MS = 20_000;
// Eight cards are about 2,500 tokens, and a model may reason before the JSON.
const MAX_TOKENS = 6144;

interface StoredCard {
  item_id: string;
  lang: Lang;
  headline: string | null;
  summary: string | null;
  more: string | null;
  facts: string | null;
  attempts: number;
  reject_reason: string | null;
  created_at: number;
}

interface StoryRow {
  id: string;
  title: string;
  title_vi: string | null;
  source: string | null;
}

type Brief = Record<Lang, TldrBullet[]>;

interface CardWork {
  id: string;
  want: Lang[];
  english?: StoryCardText;
  fix?: CardPromptItem["fix"];
}

interface StoryCardsStats {
  written: number;
  rejected: number;
  tokens: number;
  reason: string;
  /** One `<id>/<lang>=<verdict>` for each answer of a dry run. */
  preview: string[];
}

/** A card is written once. Only a rejected answer is asked for again. */
function cardIsDue(stored: StoredCard | undefined, nowMs: number): boolean {
  if (!stored) return true;
  return (
    stored.headline === null &&
    stored.attempts < STORY_CARDS_MAX_ATTEMPTS &&
    nowMs - stored.created_at >= STORY_CARDS_RETRY_MS
  );
}

function marks(ids: readonly string[]): string {
  return ids.map(() => "?").join(",");
}

async function loadBrief(env: Env): Promise<Brief> {
  const row = await env.DB.prepare(
    "SELECT bullets_en, bullets_vi FROM tldr_snapshots ORDER BY date DESC LIMIT 1"
  ).first<{ bullets_en: string | null; bullets_vi: string | null }>();
  return {
    en: parseStoredBullets(JSON.parse(row?.bullets_en || "[]")),
    vi: parseStoredBullets(JSON.parse(row?.bullets_vi || "[]")),
  };
}

async function loadStored(
  env: Env,
  ids: string[]
): Promise<Map<string, StoredCard>> {
  const { results } = await env.DB.prepare(
    `SELECT item_id, lang, headline, summary, more, facts, attempts,
            reject_reason, created_at
       FROM story_cards WHERE item_id IN (${marks(ids)})`
  )
    .bind(...ids)
    .all<StoredCard>();
  return new Map(results.map((row) => [`${row.item_id}:${row.lang}`, row]));
}

function dueWork(
  ids: readonly string[],
  stored: ReadonlyMap<string, StoredCard>,
  nowMs: number
): CardWork[] {
  return ids.flatMap((id): CardWork[] => {
    const want = CARD_LANGS.filter((lang) =>
      cardIsDue(stored.get(`${id}:${lang}`), nowMs)
    );
    if (want.length === 0) return [];
    const work: CardWork = { id, want };
    const en = stored.get(`${id}:en`);
    if (en?.headline && en.summary) {
      work.english = {
        headline: en.headline,
        summary: en.summary,
        more: en.more,
        facts: JSON.parse(en.facts ?? "[]"),
      };
    }
    for (const lang of want) {
      const reason = stored.get(`${id}:${lang}`)?.reject_reason;
      if (reason) work.fix = { ...work.fix, [lang]: cardFix(reason) };
    }
    return [work];
  });
}

async function loadStories(
  env: Env,
  ids: string[]
): Promise<{ stories: Map<string, StoryRow>; quotes: Map<string, string[]> }> {
  const [items, sources] = await env.DB.batch([
    env.DB.prepare(
      `SELECT i.id, i.title, t.title AS title_vi, i.summary AS source
         FROM items i
         LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
        WHERE i.id IN (${marks(ids)}) AND i.status = 'published'`
    ).bind(...ids),
    env.DB.prepare(
      `SELECT item_id, quote FROM item_sources
        WHERE item_id IN (${marks(ids)}) AND TRIM(quote) != ''
        ORDER BY item_id, position`
    ).bind(...ids),
  ]);
  const quotes = new Map<string, string[]>();
  for (const row of sources.results as { item_id: string; quote: string }[]) {
    const list = quotes.get(row.item_id) ?? [];
    if (list.length === QUOTES_MAX) continue;
    const quote = row.quote.replace(/\s+/g, " ").trim();
    quotes.set(row.item_id, [...list, quote.slice(0, QUOTE_PROMPT_MAX)]);
  }
  return {
    stories: new Map((items.results as StoryRow[]).map((row) => [row.id, row])),
    quotes,
  };
}

function briefSentence(bullets: TldrBullet[], id: string): string | undefined {
  return bullets.find((bullet) => bullet.item_ids?.[0] === id)?.text;
}

function promptItem(
  i: number,
  work: CardWork,
  story: StoryRow,
  quotes: string[] | undefined,
  brief: Brief
): CardPromptItem {
  const { title, summary } = sentSource(
    { i, title: story.title, summary: story.source ?? "", sourceLang: "en" },
    false
  );
  return {
    i,
    title,
    title_vi: story.title_vi || undefined,
    text: (summary ?? "").slice(0, SOURCE_PROMPT_MAX),
    brief_en: briefSentence(brief.en, work.id),
    brief_vi: briefSentence(brief.vi, work.id),
    quotes,
    want: work.want,
    english: work.english,
    fix: work.fix,
  };
}

/** Every text the prompt gave for a story, so where its numbers may come from. */
function givenText(item: CardPromptItem): string {
  return [
    item.title,
    item.title_vi,
    item.text,
    item.brief_en,
    item.brief_vi,
    ...(item.quotes ?? []),
  ]
    .filter(Boolean)
    .join("\n");
}

async function callModel(
  env: Env,
  items: CardPromptItem[],
  timeoutMs: number
): Promise<AnyrouterCallResult> {
  const requested = new Set(items.map((item) => item.i));
  const system = items.some((item) => item.want.includes("vi"))
    ? await viSystemPrompt(
        env,
        CARDS_SYSTEM_VI,
        items.map(givenText).join("\n")
      )
    : CARDS_SYSTEM;
  return callAnyrouter(
    env,
    [
      { role: "system", content: system },
      { role: "user", content: cardsPrompt(items) },
    ],
    {
      json: true,
      modelSpec: env.ANYROUTER_TRANSLATE_MODEL,
      task: "story-card",
      sensitive: true,
      timeoutMs,
      maxSliceMs: TRANSLATE_SLICE_MAX_MS,
      firstTokenMs: TRANSLATE_FIRST_TOKEN_MS,
      maxTokens: MAX_TOKENS,
      accept: (raw) => {
        try {
          return parseCardAnswers(parseJson(raw), requested).size > 0;
        } catch {
          return false;
        }
      },
    }
  );
}

async function writeCard(
  env: Env,
  id: string,
  lang: Lang,
  verdict: CardVerdict,
  model: string,
  nowMs: number
): Promise<void> {
  const card = verdict.ok ? verdict.card : null;
  await env.DB.prepare(
    `INSERT INTO story_cards
       (item_id, lang, headline, summary, more, facts, prompt_version, model,
        attempts, reject_reason, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
     ON CONFLICT(item_id, lang) DO UPDATE SET
       headline = excluded.headline,
       summary = excluded.summary,
       more = excluded.more,
       facts = excluded.facts,
       prompt_version = excluded.prompt_version,
       model = excluded.model,
       attempts = story_cards.attempts + 1,
       reject_reason = excluded.reject_reason,
       created_at = excluded.created_at
     WHERE story_cards.headline IS NULL`
  )
    .bind(
      id,
      lang,
      card?.headline ?? null,
      card?.summary ?? null,
      card?.more ?? null,
      card ? JSON.stringify(card.facts) : null,
      STORY_CARDS_PROMPT_VERSION,
      model,
      verdict.ok ? null : verdict.reason,
      nowMs
    )
    .run();
}

export async function ensureStoryCards(
  env: Env,
  opts: { dryRun?: boolean; nowMs?: number } = {}
): Promise<StoryCardsStats> {
  const nowMs = opts.nowMs ?? Date.now();
  const stats: StoryCardsStats = {
    written: 0,
    rejected: 0,
    tokens: 0,
    reason: "nothing to write",
    preview: [],
  };
  const brief = await loadBrief(env);
  const leads = [...brief.en, ...brief.vi].flatMap(
    (b) => b.item_ids?.[0] ?? []
  );
  const ids = [...new Set(leads)].slice(0, MAX_STORIES);
  if (ids.length === 0) return stats;
  const waiting = dueWork(ids, await loadStored(env, ids), nowMs);
  if (waiting.length === 0) return stats;

  const { stories, quotes } = await loadStories(
    env,
    waiting.map((work) => work.id)
  );
  const due = waiting.flatMap((work) => {
    const story = stories.get(work.id);
    return story ? [{ work, story }] : [];
  });
  const rules = await loadActiveRules(env);
  const deadline = Date.now() + BUDGET_MS;
  let down = false;
  for (let at = 0; at < due.length; at += BATCH_SIZE) {
    const remaining = deadline - Date.now();
    if (remaining < CALL_MIN_MS) break;
    const batch = due.slice(at, at + BATCH_SIZE);
    const items = batch.map(({ work, story }, i) =>
      promptItem(i, work, story, quotes.get(work.id), brief)
    );
    let call: AnyrouterCallResult;
    try {
      call = await callModel(env, items, remaining);
    } catch (error) {
      console.warn("story cards call failed:", sanitizeError(error)?.message);
      down = true;
      break;
    }
    stats.tokens += call.tokens;
    const answers = parseCardAnswers(
      parseJson(call.content),
      new Set(items.map((item) => item.i))
    );
    for (const item of items) {
      const { id } = batch[item.i].story;
      for (const lang of item.want) {
        const verdict = cardVerdict({
          lang,
          answer: answers.get(item.i)?.[lang],
          title: item.title,
          source: givenText(item),
          rules,
        });
        if (verdict.ok) stats.written++;
        else stats.rejected++;
        if (opts.dryRun) {
          stats.preview.push(
            `${id.slice(0, 8)}/${lang}=${verdict.ok ? "ok" : verdict.reason}`
          );
        } else {
          await writeCard(env, id, lang, verdict, call.model, nowMs);
        }
      }
    }
  }
  stats.reason = `${due.length} due, ${stats.written} written, ${stats.rejected} rejected${
    down ? "; model chain unavailable, retry next run" : ""
  }`;
  return stats;
}

export async function generateStoryCards(ctx: IngestContext): Promise<number> {
  const { step, env, runId, steps, mode } = ctx;
  const live = mode.steps === null || mode.steps.includes("story-cards");
  if (!live && !mode.steps?.includes("story-cards-preview")) {
    skipUnselectedStep(ctx, "story-cards");
    return 0;
  }
  const dry = mode.dryRun || !live;
  const name = dry ? "story-cards-preview" : "story-cards";
  const stats = await llmStep(
    step,
    env,
    runId,
    name,
    { written: 0, tokens: 0, reason: `${name} step failed` },
    async () => {
      try {
        const result = await ensureStoryCards(env, { dryRun: dry });
        return {
          written: result.written,
          tokens: result.tokens,
          reason: [result.reason, ...result.preview].join(" "),
        };
      } catch (error) {
        console.error(`${name} step failed:`, error);
        return {
          written: 0,
          tokens: 0,
          reason: sanitizeError(error)?.message ?? `${name} failed`,
        };
      }
    },
    { config: LLM_STEP }
  );
  recordStep(
    steps,
    name,
    stats.written > 0 ? "generated" : "skipped",
    dry ? `dry run, nothing written: ${stats.reason}` : stats.reason
  );
  return stats.tokens;
}
