#!/usr/bin/env tsx
/**
 * Runs the ingest `paper-deck` step (worker/papers/deck-step.ts) as a dry
 * run against a local copy of D1, opened read-only, with the real model chain
 * and real arXiv reads, and reports what it would write: the allowance next to
 * what the run spent, and each deck's checks. Nothing is written anywhere but
 * the optional --json file.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/paper-deck-run.ts --db <file.sqlite>
 *     [--knowledge <rows.json>] [--only id,id] [--papers N] [--tokens N]
 *     [--json <out.json>]
 *
 * --db is a D1 sqlite file copied from a local Miniflare state dir (never the
 * one a dev server writes). --knowledge is the active translation_knowledge
 * rows (a remote SELECT), as in paper-deck-eval.ts; without it the copy's own
 * rows are used. --only, --papers and --tokens widen the allowance for a
 * quality sample; without them the run keeps the step's own allowance.
 * Reads ANYROUTER_LOCAL_API_KEY through bench-env, never the production key.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { type Deck, untracedNumbers } from "../src/lib/paper-deck";
import { deckStepLine } from "../worker/ingest/paper-deck";
import { setLlmCallLogger } from "../worker/llm/call-log";
import type { LlmCallLogEntry } from "../worker/llm/types";
import { deckEvidence } from "../worker/papers/deck";
import {
  deckInputFromSources,
  runPaperDecks,
} from "../worker/papers/deck-step";
import {
  DOSSIER_RUN_SUBREQUESTS,
  readFulltext,
} from "../worker/papers/dossier";
import { FirecrawlGate, SubrequestBudget } from "../worker/papers/read-source";
import { benchEnv } from "./bench-env";
import { copiedSpans, PRICES } from "./paper-deck-eval";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

/** A D1 stand-in over a sqlite file opened read-only: any write throws. */
function readOnlyD1(file: string, knowledge: unknown[] | null) {
  const db = new DatabaseSync(file, { readOnly: true });
  const prepare = (sql: string) => {
    let args: unknown[] = [];
    const rows = () =>
      knowledge && /translation_knowledge/.test(sql)
        ? knowledge
        : db.prepare(sql).all(...(args as never[]));
    const stmt = {
      bind: (...a: unknown[]) => {
        args = a;
        return stmt;
      },
      all: async () => ({ results: rows() }),
      first: async () => rows()[0] ?? null,
      run: async () => {
        throw new Error(`read-only copy: ${sql.slice(0, 60)}`);
      },
    };
    return stmt;
  };
  return {
    prepare,
    batch: async () => {
      throw new Error("read-only copy: batch");
    },
  };
}

const dbFile = arg("db");
if (!dbFile) throw new Error("--db is required");
const knowledgeFile = arg("knowledge");
const knowledge = knowledgeFile
  ? (JSON.parse(readFileSync(knowledgeFile, "utf8")) as unknown[])
  : null;
const db = readOnlyD1(dbFile, knowledge);
const env = benchEnv({}, db as never);
const calls: LlmCallLogEntry[] = [];
setLlmCallLogger((e) => {
  calls.push(e);
});

const only = arg("only")?.split(",");
const result = await runPaperDecks(env, Date.now(), {
  dryRun: true,
  subrequestsLeft: DOSSIER_RUN_SUBREQUESTS,
  only,
  papersPerRun: arg("papers") ? Number(arg("papers")) : undefined,
  runTokens: arg("tokens") ? Number(arg("tokens")) : undefined,
});

const usd = calls.reduce((t, c) => {
  const [inUsd, outUsd] = PRICES[c.model] ?? [0, 0];
  return (
    t +
    ((c.promptTokens ?? 0) * inUsd + (c.completionTokens ?? 0) * outUsd) / 1e6
  );
}, 0);
console.log(`step line: ${deckStepLine(result)}`);
console.log(
  `model calls ${calls.length} (${calls.filter((c) => !c.ok).length} failed), ${calls.map((c) => c.model).join(", ") || "-"}; USD ${usd.toFixed(5)}`
);

// The checks paper-deck-eval.ts reports, on each accepted deck: numbers that
// trace only to the full text, and 10-word runs copied from it. One more arXiv
// read per paper, here only.
const quality: Record<string, unknown>[] = [];
for (const paperId of [...new Set(result.langs.map((l) => l.paperId))]) {
  const sources = await db
    .prepare("SELECT kind, via, facts FROM paper_sources WHERE paper_id = ?")
    .bind(paperId)
    .all();
  const title =
    (
      (await db
        .prepare("SELECT title FROM papers WHERE paper_id = ?")
        .bind(paperId)
        .first()) as {
        title: string;
      } | null
    )?.title ?? paperId;
  const { input } = deckInputFromSources(title, sources.results as never);
  const read = await readFulltext(paperId, {
    budget: new SubrequestBudget(1),
    firecrawl: new FirecrawlGate(undefined, 0, 0),
  });
  const withText = { ...input, fulltext: read.ok ? read.read.text : null };
  const aText = deckEvidence(input).evidence.text;
  const b = deckEvidence(withText);
  const bOnly = JSON.stringify([
    b.payload.paper_text,
    b.payload.figure_captions,
  ]);
  for (const l of result.langs.filter((x) => x.paperId === paperId)) {
    const deck = l.deck as Deck | null;
    const row = {
      paper: paperId,
      lang: l.lang,
      ok: l.ok,
      calls: l.calls,
      model: l.model,
      tokens: l.tokens,
      seconds: Math.round(l.ms / 1000),
      reason: l.reason,
      slides: deck?.slides.length ?? 0,
      terms: deck?.glossary.length ?? 0,
      groundedOn: deck?.groundedOn ?? [],
      fullTextOnlyNumbers: deck
        ? untracedNumbers(deck, l.lang, aText)
            .flatMap((c) => c.numbers)
            .filter(
              (n) =>
                !untracedNumbers(deck, l.lang, b.evidence.text).some((c) =>
                  c.numbers.includes(n)
                )
            )
        : [],
      copiedSpans: deck && read.ok ? copiedSpans(deck, bOnly, aText) : [],
    };
    quality.push(row);
    console.log(JSON.stringify(row));
  }
}

const out = arg("json");
if (out)
  writeFileSync(
    out,
    JSON.stringify(
      { result, calls: calls.map(({ responseSnippet, ...c }) => c), quality },
      null,
      2
    )
  );
