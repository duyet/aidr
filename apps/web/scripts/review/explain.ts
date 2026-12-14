/**
 * Scores the prepared Explain text (`story_explain`, ALGORITHM.md §10f) of one
 * language over recent stories, or a file of on-device answers over the same
 * stories (plans/ios-explain-phase2.md R1). The automatic rows re-run the
 * ingest parser (`parseStoryExplain`) on each stored answer against the
 * story's own text, so a row that passed when written but fails the current
 * rules shows up. SELECT only (`wranglerSelect`), no LLM, no writes. The three
 * judged rows stay open for a reviewer who did not write the prompt.
 *
 * Run (cwd: repo root):
 *   pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang en [--stories 30] [--json out.json]
 *   pnpm --filter @aidr/web exec tsx scripts/review/explain.ts --lang vi --fixture answers.json --provenance on_device
 *
 * A fixture is { "answers": { "<item id>": { "en": {simple, why, terms[]}, "vi": {...} } } }.
 * Story texts come from D1 for the ids in it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type ExplainRejectReason,
  readStoredExplain,
} from "../../src/lib/explain";
import { enSummarySql } from "../../worker/en-summary";
import { parseStoryExplain } from "../../worker/explain/parse";
import { type StoryRow, storyTexts } from "../../worker/explain/step";
import { wranglerSelect } from "../cf-d1";
import {
  type AutoResult,
  emit,
  type RubricRow,
  SHIP_AT,
  scoreRubric,
} from "./rubric";

export type ExplainLang = "en" | "vi";

export interface ExplainStory {
  id: string;
  title: string;
  summary: string;
  reference?: { title: string; summary: string };
  /** The answer under review; null when the row is missing or was rejected. */
  answer: unknown;
}

export interface ExplainInput {
  lang: ExplainLang;
  provenance: "prepared" | "on_device";
  stories: ExplainStory[];
}

export const RUBRIC: RubricRow[] = [
  {
    id: "present",
    points: 1,
    auto: true,
    ask: "every story with own text in this language has all three fields (simple, why, 1-3 terms)",
  },
  {
    id: "length",
    points: 1,
    auto: true,
    ask: "every field is within EXPLAIN_FIELD_MAX",
  },
  {
    id: "language",
    points: 1,
    auto: true,
    ask: "no answer in the wrong language: VI text reads Vietnamese, EN text does not",
  },
  {
    id: "numbers",
    points: 1,
    auto: true,
    ask: "no number that is not in the story",
  },
  {
    id: "terms",
    points: 1,
    auto: true,
    ask: "every term is in the story's own text",
  },
  {
    id: "voice",
    points: 1,
    auto: true,
    ask: "no first person, URL, emoji or advice",
  },
  {
    id: "copy",
    points: 1,
    auto: true,
    ask: "simple is not the summary again",
  },
  {
    id: "accuracy",
    points: 1,
    ask: "says nothing the story does not, besides a plain definition",
  },
  {
    id: "plain",
    points: 1,
    ask: "simple reads for a non-expert; why gives a consequence, not the headline again",
  },
  {
    id: "natural",
    points: 1,
    ask: "EN plain English; VI house style, no translationese (aidr-unslop)",
  },
];

const ROW_OF: Record<ExplainRejectReason, string> = {
  shape: "present",
  length: "length",
  language: "language",
  numbers: "numbers",
  term_not_in_story: "terms",
  voice: "voice",
  copy: "copy",
};

const short = (id: string) => id.slice(0, 8);

export function autoChecks(input: ExplainInput): AutoResult {
  const result: AutoResult = {};
  for (const row of RUBRIC) if (row.auto) result[row.id] = [];
  for (const story of input.stories) {
    const verdict = parseStoryExplain(story.answer, input.lang, story);
    if (verdict.ok) continue;
    result[ROW_OF[verdict.reason]].push(
      `${short(story.id)} ${verdict.reason}: ${story.title.slice(0, 60)}`
    );
  }
  return result;
}

export function scoreExplain(input: ExplainInput) {
  if (input.stories.length === 0) throw new Error("no stories to score");
  return scoreRubric(
    `explain ${input.lang} ${input.provenance}, ${input.stories.length} stories`,
    RUBRIC,
    autoChecks(input)
  );
}

export function formatAnswers(input: ExplainInput): string {
  const lines: string[] = [];
  for (const s of input.stories) {
    const a = readStoredExplain(JSON.stringify(s.answer ?? null));
    lines.push("", `${short(s.id)}  ${s.title}`, `  summary: ${s.summary}`);
    if (!a) {
      lines.push("  (no answer)");
      continue;
    }
    lines.push(`  simple: ${a.simple}`, `  why: ${a.why}`);
    for (const t of a.terms) lines.push(`  term: ${t.term}: ${t.definition}`);
  }
  return lines.join("\n");
}

const HEX_ID = /^[0-9a-f]{8,64}$/;

function parseBody(body: unknown): unknown {
  if (typeof body !== "string") return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function selectStories(where: string, lang: ExplainLang): ExplainStory[] {
  const rows = wranglerSelect(
    `SELECT i.id, i.source_lang, i.title, ${enSummarySql("i")} AS summary,
            t.title AS title_vi, t.summary AS summary_vi, e.body AS body
       FROM items i
       LEFT JOIN translations t ON t.item_id = i.id AND t.lang = 'vi'
       LEFT JOIN story_explain e ON e.item_id = i.id AND e.lang = '${lang}'
      WHERE i.status = 'published' AND ${where}
      ORDER BY i.published_at DESC`
  );
  const stories: ExplainStory[] = [];
  for (const r of rows) {
    const texts = storyTexts(r as unknown as StoryRow);
    const own = texts[lang];
    if (!own) continue;
    stories.push({
      id: String(r.id),
      ...own,
      ...(lang === "vi" && texts.en ? { reference: texts.en } : {}),
      answer: parseBody(r.body),
    });
  }
  return stories;
}

export function loadStored(lang: ExplainLang, stories: number): ExplainStory[] {
  if (!Number.isInteger(stories) || stories < 1 || stories > 200) {
    throw new Error(`bad --stories ${stories}`);
  }
  return selectStories(
    `i.id IN (SELECT item_id FROM story_explain GROUP BY item_id ORDER BY MAX(created_at) DESC LIMIT ${stories})`,
    lang
  );
}

export function loadFixture(lang: ExplainLang, path: string): ExplainStory[] {
  const parsed = JSON.parse(readFileSync(path, "utf8")) as {
    answers?: Record<string, Partial<Record<ExplainLang, unknown>>>;
  };
  const answers = parsed.answers ?? {};
  const ids = Object.keys(answers).filter((id) => HEX_ID.test(id));
  if (ids.length === 0) throw new Error(`no item ids in ${path}`);
  const list = ids.map((id) => `'${id}'`).join(",");
  return selectStories(`i.id IN (${list})`, lang).map((s) => ({
    ...s,
    answer: answers[s.id]?.[lang] ?? null,
  }));
}

function main(argv: readonly string[]): void {
  const flag = (name: string) => {
    const at = argv.indexOf(name);
    return at >= 0 ? argv[at + 1] : undefined;
  };
  const lang = flag("--lang");
  if (lang !== "en" && lang !== "vi") throw new Error("--lang en|vi");
  const provenance = flag("--provenance") ?? "prepared";
  if (provenance !== "prepared" && provenance !== "on_device") {
    throw new Error("--provenance prepared|on_device");
  }
  const fixture = flag("--fixture");
  const stories = fixture
    ? loadFixture(lang, fixture)
    : loadStored(lang, Number(flag("--stories") ?? 30));
  const input: ExplainInput = { lang, provenance, stories };
  const report = scoreExplain(input);
  emit([report], argv);
  console.log(formatAnswers(input));
  const language = report.rows.find((r) => r.id === "language");
  if (report.earned + report.open < SHIP_AT || language?.result === "FAIL") {
    process.exitCode = 1;
  }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
