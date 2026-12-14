#!/usr/bin/env tsx
/**
 * Measures paper thumbnails on real papers and writes the SQL that gives
 * existing rows their picture. Nothing is written to D1: it reads the public
 * sources and prints (and optionally saves) what a sweep would store.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/paper-thumbnails.ts \
 *     [--days 30] [--per-day 8] [--sql <file>] [--json <file>] [<paper id>...]
 *
 * The population is the Hugging Face Daily Papers of the last --days days, the
 * --per-day most upvoted of each day (what /papers and the apps list), or the
 * paper ids given. For each paper it runs the same steps as the ingest step,
 * and also looks at every source on its own, so the coverage of each is known
 * and not only the first that won:
 *   figure  the first real figure of its arXiv HTML page (one read, 3 seconds
 *           after the last arXiv request)
 *   hf      one HEAD of Hugging Face's social card
 *   repo    its code repo, from Hugging Face's paper API, then GitHub's preview
 * The --sql file holds one UPDATE per paper that has a picture. It never lowers
 * a stored source (figure over hf over repo), so it is safe to apply on top of
 * what the sweeps already stored. Applying it is the owner's step:
 *   wrangler d1 execute <db> --remote --file <file>
 */
import { writeFileSync } from "node:fs";
import { normalizeArxivId } from "../src/lib/paper";
import {
  isThumbSourceUrl,
  type PaperThumb,
  repoThumbUrl,
  type ThumbSource,
} from "../src/lib/paper-thumb";
import { arxivGap, arxivHtmlUrl } from "../worker/papers/dossier";
import { parseHfPaper } from "../worker/papers/dossier-parse";
import {
  FirecrawlGate,
  jsonParser,
  readSource,
  SubrequestBudget,
} from "../worker/papers/read-source";
import { fetchHfDate } from "../worker/papers/sources";
import {
  firstArxivFigure,
  hfThumbExists,
  pickThumbnail,
} from "../worker/papers/thumbnail";

function flag(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
}

const DAY_MS = 86_400_000;

async function population(): Promise<{ id: string; day: string }[]> {
  const given = process.argv
    .slice(2)
    .filter(
      (a, i, all) => /^\d{4}\.\d{4,5}$/.test(a) && !all[i - 1]?.startsWith("--")
    );
  if (given.length) return given.map((id) => ({ id, day: "given" }));
  const days = Number(flag("days", "30"));
  const perDay = Number(flag("per-day", "8"));
  const out: { id: string; day: string }[] = [];
  for (let d = 1; d <= days; d++) {
    const day = new Date(Date.now() - d * DAY_MS).toISOString().slice(0, 10);
    const facts = await fetchHfDate(day);
    const top = facts
      .sort(
        (a, b) => b.upvotes - a.upvotes || a.paperId.localeCompare(b.paperId)
      )
      .slice(0, perDay);
    for (const f of top) out.push({ id: f.paperId, day });
  }
  return out;
}

interface Row {
  paper: string;
  day: string;
  figure: string | null;
  hf: boolean;
  repo: string | null;
  picked: ThumbSource | null;
  pickedWithoutRepo: ThumbSource | null;
  url: string | null;
}

async function main() {
  const papers = await population();
  console.error(`${papers.length} papers`);
  const gate = new FirecrawlGate(undefined, 0, 0);
  const rows: Row[] = [];
  for (const [n, { id, day }] of papers.entries()) {
    const arxivId = normalizeArxivId(id);
    if (!arxivId) continue;
    const ctx = { budget: new SubrequestBudget(10), firecrawl: gate };
    await arxivGap({});
    const url = arxivHtmlUrl(arxivId);
    const page = await readSource(url, ctx, {
      parse: (text) => {
        const figure = firstArxivFigure(text, url);
        return figure ? { figure } : null;
      },
    });
    const figure = page.ok ? page.value.figure : null;
    const hf = await hfThumbExists(arxivId, ctx.budget);
    const paperApi = await readSource(
      `https://huggingface.co/api/papers/${arxivId}`,
      ctx,
      {
        parse: jsonParser(parseHfPaper),
        headers: { Accept: "application/json" },
      }
    );
    const repo = paperApi.ok ? paperApi.value.githubRepo : null;
    const inputs = { arxivId, figure, onHf: true, probeHf: async () => hf };
    const picked: PaperThumb | null = await pickThumbnail({ ...inputs, repo });
    const withoutRepo = await pickThumbnail({ ...inputs, repo: null });
    rows.push({
      paper: id,
      day,
      figure,
      hf,
      repo,
      picked: picked?.source ?? null,
      pickedWithoutRepo: withoutRepo?.source ?? null,
      url: picked?.url ?? null,
    });
    if ((n + 1) % 10 === 0) console.error(`${n + 1} of ${papers.length}`);
  }

  const total = rows.length;
  const pct = (k: number) =>
    `${k} of ${total} (${((100 * k) / total).toFixed(0)}%)`;
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const summary = {
    papers: total,
    withFigure: pct(count((r) => r.figure !== null)),
    withHfCard: pct(count((r) => r.hf)),
    withRepo: pct(
      count((r) => r.repo !== null && repoThumbUrl(r.repo) !== null)
    ),
    firstWinnerFigure: pct(count((r) => r.picked === "figure")),
    firstWinnerHf: pct(count((r) => r.picked === "hf")),
    firstWinnerRepo: pct(count((r) => r.picked === "repo")),
    tile: pct(count((r) => r.picked === null)),
    tileWithoutRepoLookup: pct(count((r) => r.pickedWithoutRepo === null)),
  };
  console.log(JSON.stringify(summary, null, 2));

  const json = flag("json", "");
  if (json) writeFileSync(json, JSON.stringify({ summary, rows }, null, 2));
  const sqlFile = flag("sql", "");
  if (sqlFile) {
    const now = Math.floor(Date.now() / 1000);
    const rank = (c: string) =>
      `CASE ${c} WHEN 'figure' THEN 0 WHEN 'hf' THEN 1 WHEN 'repo' THEN 2 END`;
    const lines = rows
      .filter(
        (r) =>
          r.picked && r.url && isThumbSourceUrl(r.url) && !r.url.includes("'")
      )
      .map(
        (r) =>
          `UPDATE papers SET thumbnail_url = '${r.url}', thumbnail_source = '${r.picked}', thumbnail_at = ${now} WHERE paper_id = '${r.paper}' AND (thumbnail_source IS NULL OR ${rank(`'${r.picked}'`)} <= ${rank("thumbnail_source")});`
      );
    writeFileSync(sqlFile, `${lines.join("\n")}\n`);
    console.error(`${lines.length} statements in ${sqlFile}`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
