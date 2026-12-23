#!/usr/bin/env tsx
/**
 * Builds paper dossiers locally (DESIGN.md §13, unit 3) and prints which
 * sources each paper has, so a reviewer can rerun the measurement.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/paper-dossier.ts \
 *     [--x <paper>=<status id>]... [--pwc <paper>=<paperswithcode.co id>]...
 *     [--no-rerun] [--json <file>] <paper id>...
 *
 * A paper id is an arXiv id (2612.05429) or "ubm", the Universal Brain Model of
 * the source probe: it has no arXiv id, so its paperswithcode.co id and its
 * author post are hand-attached by default (--pwc and --x override).
 *
 * It runs the same `sweepDossiers` the ingest step runs, one paper at a time,
 * against an in-memory D1 (Miniflare) holding the migrations it needs, with
 * real network reads. Every call into `fetch` is counted, redirects and
 * Firecrawl included. Then it runs the sweep a second time and prints the
 * rows that run wrote: none, unless a live count (upvotes, likes, views)
 * moved between the two runs, and then it names the fields. Nothing is
 * written outside memory and the optional --json file. Firecrawl is used only
 * when FIRECRAWL_API_KEY is set in the environment.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Miniflare } from "miniflare";
import { SOURCE_KINDS, type SourceKind } from "../src/lib/paper-source";
import { sweepDossiers } from "../worker/papers/dossier";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = [
  "0001_init.sql",
  "0002_item_sources.sql",
  "0005_duplicate_of.sql",
  "0089_paper_of_day.sql",
  "0090_model_releases.sql",
  "0098_papers.sql",
  "0099_model_release_benchmarks.sql",
  "0101_model_release_history.sql",
  "0104_paper_sources.sql",
  "0108_paper_thumbnails.sql",
  "0109_paper_trend_days.sql",
  "0118_semantic.sql",
];

/** Found by hand in the source probe: no source links these threads. */
const HAND_X: Record<string, string> = {
  ubm: "2130621090518974743",
  "2612.11222": "2130297327709790651",
  "2612.17172": "2131809666875396570",
};
const HAND_PWC: Record<string, string> = { ubm: "134857" };

function flags(name: string): string[] {
  const out: string[] = [];
  process.argv.forEach((a, i) => {
    if (a === `--${name}`) out.push(process.argv[i + 1]);
  });
  return out;
}

function pairs(name: string): Record<string, string> {
  return Object.fromEntries(
    flags(name).map((p) => p.split("=") as [string, string])
  );
}

function statements(sql: string): string[] {
  return sql
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Stored {
  paper_id: string;
  kind: string;
  url: string;
  via: string;
  status: number;
  facts: string;
  fetched_at: number;
}

function changedFields(before: string, after: string): string[] {
  const a = JSON.parse(before) as Record<string, unknown>;
  const b = JSON.parse(after) as Record<string, unknown>;
  return Object.keys({ ...a, ...b }).filter(
    (k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])
  );
}

async function main() {
  const ids = process.argv
    .slice(2)
    .filter(
      (a, i, all) =>
        !a.startsWith("--") &&
        !all[i - 1]?.startsWith("--x") &&
        !all[i - 1]?.startsWith("--pwc") &&
        all[i - 1] !== "--json"
    );
  if (ids.length === 0) throw new Error("give at least one paper id");
  const attach = { ...HAND_X, ...pairs("x") };
  const pwcIds = { ...HAND_PWC, ...pairs("pwc") };

  const mf = new Miniflare({
    workers: [
      {
        config: {
          name: "paper-dossier",
          compatibilityDate: "2026-09-25",
          manifest: {
            mainModule: "main.mjs",
            modules: {
              "main.mjs": {
                type: "esm",
                contents: "export default { fetch: () => new Response('ok') };",
              },
            },
          },
          env: { DB: { type: "d1" } },
        },
      },
    ],
  });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  for (const name of MIGRATIONS)
    for (const sql of statements(
      readFileSync(path.join(WEB, "migrations", name), "utf8")
    ))
      await db.prepare(sql).run();
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  for (const id of ids)
    await db
      .prepare(
        "INSERT INTO papers (paper_id, title, authors, listed_on, upvotes, first_seen_at, updated_at) VALUES (?, ?, '[]', ?, 100, ?, ?)"
      )
      .bind(id, id, today, nowSec, nowSec)
      .run();

  const realFetch = globalThis.fetch;
  let calls: string[] = [];
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input instanceof Request ? input.url : input));
    return realFetch(input, init);
  }) as typeof fetch;
  const env = { DB: db, FIRECRAWL_API_KEY: process.env.FIRECRAWL_API_KEY };
  const opts = (id: string) => ({
    only: [id],
    attach: attach[id] ? { [id]: [attach[id]] } : {},
    pwcIds,
    stepMs: 600_000,
  });

  const rows: Record<string, unknown>[] = [];
  const kindTotals = Object.fromEntries(
    SOURCE_KINDS.map((k) => [k, 0])
  ) as Record<SourceKind, number>;
  let htmlFull = 0;
  for (const id of ids) {
    calls = [];
    const t0 = Date.now();
    const res = await sweepDossiers(env, nowMs, opts(id));
    const sec = (Date.now() - t0) / 1000;
    const sweep = res.swept[0];
    if (!sweep) {
      rows.push({ paper: id, note: res.notes.join("; ") || "not swept" });
      continue;
    }
    for (const k of SOURCE_KINDS) kindTotals[k] += sweep.coverage[k].found;
    const full = await db
      .prepare(
        "SELECT via FROM paper_sources WHERE paper_id = ? AND kind = 'fulltext'"
      )
      .bind(id)
      .first<{ via: string }>();
    if (full?.via === "fetch") htmlFull++;
    rows.push({
      paper: id,
      ...Object.fromEntries(
        SOURCE_KINDS.map((k) => [
          k,
          sweep.coverage[k].found
            ? `yes${sweep.coverage[k].note ? ` (${sweep.coverage[k].note})` : ""}`
            : `no: ${sweep.coverage[k].note}`,
        ])
      ),
      counted: sweep.subrequests,
      fetchCalls: calls.length,
      firecrawl: sweep.firecrawl,
      seconds: Number(sec.toFixed(1)),
    });
  }

  const snapshot = async () =>
    (
      await db
        .prepare("SELECT * FROM paper_sources ORDER BY paper_id, kind, url")
        .all<Stored>()
    ).results ?? [];
  const first = await snapshot();
  let second: {
    total: number;
    changed: { paper: string; kind: string; fields: string[] }[];
  } | null = null;
  if (!process.argv.includes("--no-rerun")) {
    // Make every paper due again, then sweep once more.
    await db
      .prepare("UPDATE papers SET dossier_at = NULL, dossier_due = NULL")
      .run();
    let total = 0;
    for (const id of ids)
      total += (await sweepDossiers(env, nowMs, opts(id))).changed;
    const after = await snapshot();
    const key = (r: Stored) => `${r.paper_id} ${r.kind} ${r.url}`;
    const was = new Map(first.map((r) => [key(r), r]));
    second = {
      total,
      changed: after
        .filter((r) => was.get(key(r))?.fetched_at !== r.fetched_at)
        .map((r) => ({
          paper: r.paper_id,
          kind: r.kind,
          fields: changedFields(was.get(key(r))?.facts ?? "{}", r.facts),
        })),
    };
  }
  globalThis.fetch = realFetch;

  console.table(rows);
  console.log("papers with a source of each kind:", kindTotals);
  console.log(`full text read from arXiv HTML: ${htmlFull} of ${ids.length}`);
  console.log(
    second
      ? `second run wrote ${second.total} rows${second.changed.length ? ": " + JSON.stringify(second.changed) : ""}`
      : "second run skipped"
  );
  const json = flags("json")[0];
  if (json)
    writeFileSync(
      json,
      JSON.stringify(
        {
          rows,
          kindTotals,
          htmlFull,
          second,
          stored: first.map((r) => ({ ...r, facts: JSON.parse(r.facts) })),
        },
        null,
        2
      )
    );
  await mf.dispose();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
