#!/usr/bin/env tsx
/**
 * Unit 1 of plans/paper-analyzer-2026-12/DESIGN.md §13: write paper decks
 * from the saved source probe and measure them, with no Worker step.
 *
 * Usage (from apps/web):
 *   pnpm exec tsx scripts/paper-deck-eval.ts run --raw <probe raw dir>
 *        --ubm-text <ubm.txt> --out <dir> [--knowledge <rows.json>]
 *        [--papers 2612.05429,ubm] [--inputs A,B] [--langs en,vi] [--concurrency 3]
 *        [--model openai/gpt-6-luna]
 *   pnpm exec tsx scripts/paper-deck-eval.ts report --out <dir> [--md <file>]
 *   pnpm exec tsx scripts/paper-deck-eval.ts replay --out <dir> --raw <dir>
 *   pnpm exec tsx scripts/paper-deck-eval.ts render --out <dir> --proto <dir>
 *        --dest <dir> --cells 2612.05429:A,ubm:B
 *
 * Input A is the abstract, the Hugging Face ai_summary and keywords, the
 * paperswithcode.co tldr and method names, and the author thread. Input B is
 * A plus section text and figure captions from arXiv HTML (the PDF text for
 * the Universal Brain Model). B's text goes to the model only: nothing here
 * writes it to disk; runs.jsonl keeps decks, counts and reject reasons.
 *
 * Reads ANYROUTER_LOCAL_API_KEY through bench-env (never the production
 * key). --knowledge is the active translation_knowledge rows, read once from
 * remote D1 with a SELECT; without it the Vietnamese glossary block is empty.
 */
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  type Deck,
  deckTexts,
  numberValues,
  parseDeck,
  type RichText,
  richPlain,
  untracedNumbers,
  type Visual,
} from "../src/lib/paper-deck";
import { resetUnavailableModels } from "../worker/llm/breaker";
import { setLlmCallLogger } from "../worker/llm/call-log";
import { parseJson } from "../worker/llm/json";
import {
  type DeckInput,
  type DeckRun,
  deckEvidence,
  writeEnglishDeck,
  writeVietnameseDeck,
} from "../worker/papers/deck";
import { arxivFullText } from "../worker/papers/dossier-parse";
import { benchEnv, stubDb } from "./bench-env";

type InputKind = "A" | "B";
type Lang = "en" | "vi";

const PAPERS = [
  "2612.05429",
  "2612.05701",
  "2612.11222",
  "2612.11463",
  "2612.11844",
  "2612.14777",
  "2612.17172",
  "2612.17181",
  "2612.17246",
  "ubm",
] as const;
const UBM_PWC_ID = "134857";

/** Author or lab posts from the probe, checked by hand: aggregators (HuggingPapers, paperswithcodee, _akhaliq) are not authors. */
const THREADS: Record<
  string,
  { file: string; handle: string; isAuthor: boolean; thread: boolean }
> = {
  ubm: {
    file: "fxtwitter-thread-JeanRemiKing-2130621090518974743.json",
    handle: "@JeanRemiKing",
    isAuthor: true,
    thread: true,
  },
  "2612.11222": {
    file: "fx/2130297327709790651.json",
    handle: "@HyunwookEE",
    isAuthor: true,
    thread: false,
  },
  "2612.17172": {
    file: "fx/2131809666875396570.json",
    handle: "@DAGroupPKU",
    isAuthor: false,
    thread: false,
  },
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function need(name: string): string {
  const v = arg(name);
  if (!v) throw new Error(`--${name} is required`);
  return v;
}

/** The Universal Brain Model PDF text; only the ubm paper needs it. */
function ubmTextArg(): string {
  const f = arg("ubm-text");
  return f ? readFileSync(f, "utf8") : "";
}

function readJson(file: string): any {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Sections of the Universal Brain Model PDF text, split on its numbered top-level headings. */
function pdfFullText(text: string): NonNullable<DeckInput["fulltext"]> {
  const lines = text.split("\n");
  const heads = lines.flatMap((l, i) => {
    const m = /^\s{0,8}(\d)\s{2,}([A-Z][A-Za-z ]+)\s*$/.exec(l);
    return m ? [{ i, heading: m[2].trim() }] : [];
  });
  const firstHead = heads[0]?.i ?? lines.length;
  const abstractEnd = lines.findIndex((l) => /Correspondence:/.test(l));
  const sections = [
    {
      heading: "Introduction",
      text: lines.slice(abstractEnd + 1, firstHead).join(" "),
    },
    ...heads.map((h, k) => ({
      heading: h.heading,
      text: lines.slice(h.i + 1, heads[k + 1]?.i ?? lines.length).join(" "),
    })),
  ].map((s) => ({
    heading: s.heading,
    text: s.text.replace(/\s+/g, " ").trim(),
  }));
  const captions = [
    ...text.matchAll(
      /(?:^|\n)\s*(Figure \d+[\s.:|][^\n]*(?:\n(?!\s*\n)[^\n]*){0,4})/g
    ),
  ].map((m) => m[1].replace(/\s+/g, " ").trim());
  return { sections, captions };
}

function threadText(raw: any, isThread: boolean): string[] {
  if (isThread) return (raw.thread as any[]).map((t) => String(t.text ?? ""));
  return [String(raw.tweet?.text ?? "")];
}

interface PaperInputs {
  id: string;
  title: string;
  A: DeckInput;
  B: DeckInput;
  /** Only for the checks below; never written. */
  aText: string;
  bOnlyText: string;
}

function loadPaper(id: string, raw: string, ubmText: string): PaperInputs {
  const p = (f: string) => path.join(raw, f);
  const samples = path.join(raw, "../samples");
  const pwcId = id === "ubm" ? UBM_PWC_ID : id;
  const maybe = (f: string) => (existsSync(p(f)) ? readJson(p(f)) : null);
  const pwc = maybe(`pwc-${pwcId}.json`);
  const methods: string[] =
    maybe(`pwc-${pwcId}-methods.json`)?.results?.map((m: any) =>
      String(m.name)
    ) ?? [];
  const hf = id === "ubm" ? null : maybe(`hf-${id}.json`);
  const t = THREADS[id];
  const x = t
    ? {
        handle: t.handle,
        isAuthor: t.isAuthor,
        thread: threadText(
          readJson(
            t.file.startsWith("fx/") ? p(t.file) : path.join(samples, t.file)
          ),
          t.thread
        ),
      }
    : null;
  const A: DeckInput = {
    title: String(hf?.title ?? pwc?.title),
    abstract: String(hf?.summary ?? pwc?.abstract)
      .replace(/\s+/g, " ")
      .trim(),
    hf: hf
      ? { aiSummary: hf.ai_summary ?? null, keywords: hf.ai_keywords ?? [] }
      : null,
    pwc: pwc ? { tldr: pwc.tldr ?? null, methods } : null,
    x,
    fulltext: null,
  };
  const fulltext =
    id === "ubm"
      ? pdfFullText(ubmText)
      : arxivFullText(readFileSync(p(`arxiv-html-${id}.html`), "utf8"));
  const B: DeckInput = { ...A, fulltext };
  const aText = deckEvidence(A).evidence.text;
  const bPayload = deckEvidence(B).payload;
  const bOnlyText = JSON.stringify([
    bPayload.paper_text,
    bPayload.figure_captions,
  ]);
  return { id, title: A.title, A, B, aText, bOnlyText };
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Runs of 10 or more words a deck shares with the full text and not with input A. */
export function copiedSpans(
  deck: Deck,
  bOnly: string,
  aText: string
): string[] {
  const n = 10;
  const grams = (ws: string[]) => {
    const out = new Set<string>();
    for (let i = 0; i + n <= ws.length; i++)
      out.add(ws.slice(i, i + n).join(" "));
    return out;
  };
  const b = grams(words(bOnly));
  const a = grams(words(aText));
  const hits: string[] = [];
  for (const { text } of deckTextsOf(deck)) {
    const ws = words(text);
    for (let i = 0; i + n <= ws.length; i++) {
      const g = ws.slice(i, i + n).join(" ");
      if (b.has(g) && !a.has(g)) hits.push(g);
    }
  }
  return [...new Set(hits)];
}

function deckTextsOf(deck: Deck): { text: string }[] {
  return deck.slides
    .flatMap((s) => [
      s.title,
      richPlain(s.lede),
      richPlain(s.idea),
      richPlain(s.takeaway.text),
    ])
    .map((text) => ({ text }));
}

interface CellRecord {
  paper: string;
  input: InputKind;
  lang: Lang;
  ok: boolean;
  blocked: boolean;
  attempts: DeckRun["attempts"];
  deck: Deck | null;
  /** Numbers on the accepted deck that trace only to the full text (input B). */
  fullTextOnlyNumbers: string[];
  copiedSpans: string[];
  at: number;
}

function cellKey(r: Pick<CellRecord, "paper" | "input" | "lang">): string {
  return `${r.paper}:${r.input}:${r.lang}`;
}

function readRuns(out: string): CellRecord[] {
  const file = path.join(out, "runs.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

async function pool<T>(
  items: T[],
  n: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++]);
    })
  );
}

async function run(): Promise<void> {
  const raw = need("raw");
  const out = need("out");
  const ubmText = ubmTextArg();
  mkdirSync(out, { recursive: true });
  const knowledgeFile = arg("knowledge");
  const knowledge = knowledgeFile ? readJson(knowledgeFile) : [];
  const model = arg("model");
  const env = benchEnv(
    model ? { ANYROUTER_PAPER_DECK_MODEL: model } : {},
    stubDb((sql) =>
      /translation_knowledge/.test(sql) ? knowledge : []
    ) as never
  );
  setLlmCallLogger(null);
  const papers = (arg("papers")?.split(",") ?? [...PAPERS]) as string[];
  const inputs = (arg("inputs")?.split(",") ?? ["A", "B"]) as InputKind[];
  const langs = (arg("langs")?.split(",") ?? ["en", "vi"]) as Lang[];
  const done = new Map(readRuns(out).map((r) => [cellKey(r), r]));
  const jobs = papers.flatMap((paper) =>
    inputs.map((input) => ({ paper, input }))
  );
  const file = path.join(out, "runs.jsonl");
  const save = (r: CellRecord) => {
    appendFileSync(file, `${JSON.stringify(r)}\n`);
    done.set(cellKey(r), r);
    const a = r.attempts;
    console.log(
      [
        cellKey(r),
        r.ok ? "PASS" : r.blocked ? "BLOCKED" : "FAIL",
        `attempts=${a.length}`,
        `s=${(a.reduce((t, x) => t + x.ms, 0) / 1000).toFixed(0)}`,
        ...a.flatMap((x) => (x.error ? [x.error] : x.reasons.slice(0, 3))),
      ].join(" | ")
    );
  };
  await pool(
    jobs,
    Number(arg("concurrency") ?? 3),
    async ({ paper, input }) => {
      const p = loadPaper(paper, raw, ubmText);
      const deckInput = p[input];
      const { evidence } = deckEvidence(deckInput);
      const record = (lang: Lang, res: DeckRun | null): CellRecord => ({
        paper,
        input,
        lang,
        ok: Boolean(res?.deck),
        blocked: res === null,
        attempts: res?.attempts ?? [],
        deck: res?.deck ?? null,
        fullTextOnlyNumbers:
          res?.deck && input === "B"
            ? untracedNumbers(res.deck, lang, p.aText)
                .flatMap((c) => c.numbers)
                .filter(
                  (n) =>
                    !untracedNumbers(
                      res.deck as Deck,
                      lang,
                      evidence.text
                    ).some((c) => c.numbers.includes(n))
                )
            : [],
        copiedSpans:
          res?.deck && input === "B"
            ? copiedSpans(res.deck, p.bOnlyText, p.aText)
            : [],
        at: Date.now(),
      });
      let en = done.get(cellKey({ paper, input, lang: "en" }))?.deck ?? null;
      if (
        langs.includes("en") &&
        !done.has(cellKey({ paper, input, lang: "en" }))
      ) {
        resetUnavailableModels();
        const res = await writeEnglishDeck(env, deckInput);
        en = res.deck;
        save(record("en", res));
      }
      if (
        langs.includes("vi") &&
        !done.has(cellKey({ paper, input, lang: "vi" }))
      ) {
        if (!en) return save(record("vi", null));
        resetUnavailableModels();
        save(record("vi", await writeVietnameseDeck(env, deckInput, en)));
      }
    }
  );
}

function sum(xs: (number | null)[]): number {
  return xs.reduce<number>((t, x) => t + (x ?? 0), 0);
}

const CAP_RE = /is (\d+) chars, cap (\d+)/;

/** AnyRouter list prices in USD per million tokens (in, out), read with list_models on 2026-12-14. Streamed answers carry no cost, so the report prices tokens. */
export const PRICES: Record<string, [number, number]> = {
  "openai/gpt-6-luna": [0.05, 0.25],
  "openai/gpt-5.6-luna": [0.1, 0.6],
  "deepseek/deepseek-v4-flash": [0.042448, 0.084896],
  "anthropic/claude-haiku-5-5": [0.1, 0.5],
};

/** An attempt's price from its tokens; a free model, or one not listed, costs 0. */
function attemptUsd(a: DeckRun["attempts"][number]): number {
  const [inUsd, outUsd] = PRICES[a.model ?? ""] ?? [0, 0];
  return (
    ((a.promptTokens ?? 0) * inUsd + (a.completionTokens ?? 0) * outUsd) / 1e6
  );
}

/** True when an attempt failed only on caps, each by at most 10%. */
function withinLooserCaps(a: DeckRun["attempts"][number]): boolean {
  return (
    a.reasons.length > 0 &&
    a.reasons.every((r) => {
      const m = CAP_RE.exec(r);
      return m !== null && Number(m[1]) <= Number(m[2]) * 1.1;
    })
  );
}

function numberReasons(reasons: string[]): number {
  return reasons.filter((r) => r.endsWith("which the sources do not")).length;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
}

function report(): void {
  const out = need("out");
  const runs = readRuns(out);
  const papers = [...new Set(runs.map((r) => r.paper))];
  const rows = papers
    .flatMap((paper) =>
      (["A", "B"] as const).flatMap((input) =>
        (["en", "vi"] as const).map(
          (lang) =>
            runs.findLast(
              (r) => r.paper === paper && r.input === input && r.lang === lang
            ) ?? null
        )
      )
    )
    .filter((r): r is CellRecord => r !== null);
  const line = (r: CellRecord) => {
    const a = r.attempts;
    const passAt = a.findIndex((x) => x.ok) + 1;
    const verdict = r.blocked
      ? "blocked (EN failed)"
      : r.ok
        ? `pass (attempt ${passAt})`
        : "fail";
    const untraced =
      a
        .map((x) => (x.error ? "err" : String(numberReasons(x.reasons))))
        .join(" → ") || "-";
    const why = r.ok
      ? ""
      : a
          .map((x) => x.error ?? x.reasons.slice(0, 2).join("; "))
          .join(" / ")
          .replace(/\|/g, "/")
          .slice(0, 160);
    const shape = r.deck
      ? `${r.deck.slides.length}${r.deck.slides.some((s) => s.section === "limits") ? " + limits" : ""}`
      : "-";
    const claims = r.deck
      ? deckTexts(r.deck).reduce(
          (n, t) => n + numberValues(t.text, r.lang).length,
          0
        )
      : "-";
    const served = [...new Set(a.map((x) => x.model ?? "error"))].join(", ");
    return `| ${r.paper} | ${r.input} | ${r.lang} | ${verdict} | ${served} | ${shape} | ${claims} | ${sum(a.map((x) => x.promptTokens))} | ${sum(a.map((x) => x.completionTokens))} | ${(sum(a.map((x) => x.ms)) / 1000).toFixed(0)} | ${sum(a.map(attemptUsd)).toFixed(4)} | ${untraced} | ${r.fullTextOnlyNumbers.length} | ${r.copiedSpans.length} | ${why} |`;
  };
  const cellsOf = (input: InputKind, lang: Lang) =>
    rows.filter((r) => r.input === input && r.lang === lang);
  const tally = (input: InputKind, lang: Lang) => {
    const cells = cellsOf(input, lang);
    return `${cells.filter((r) => r.ok).length}/${cells.length}`;
  };
  /** Per deck that ran (blocked cells excluded): medians of the attempt sums. */
  const cost = (input: InputKind, lang: Lang) => {
    const ran = cellsOf(input, lang).filter((r) => !r.blocked);
    if (!ran.length) return null;
    const per = (f: (x: DeckRun["attempts"][number]) => number | null) =>
      ran.map((r) => sum(r.attempts.map(f)));
    const usd = per(attemptUsd);
    return `| ${input} | ${lang} | ${tally(input, lang)} | ${median(per((x) => x.promptTokens))} | ${median(per((x) => x.completionTokens))} | ${(median(per((x) => x.ms)) / 1000).toFixed(0)} | ${(usd.reduce((t, x) => t + x, 0) / usd.length).toFixed(4)} | ${ran.flatMap((r) => r.attempts).filter((x) => x.error).length} |`;
  };
  const md = [
    "| paper | input | lang | parseDeck | served by | slides | numbers on deck | tokens in | tokens out | seconds | USD | untraced numbers per attempt | numbers only in full text | 10-word spans copied from full text | first reject reasons |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(line),
    "",
    "| input | lang | pass within 2 | median tokens in | median tokens out | median seconds | mean USD | attempts lost to the provider |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...(["A", "B"] as const).flatMap((input) =>
      (["en", "vi"] as const).flatMap((lang) => cost(input, lang) ?? [])
    ),
    "",
    `Rejected attempts whose only problem was a cap: ${rows.flatMap((r) => r.attempts).filter((x) => x.reasons.length > 0 && x.reasons.every((y) => CAP_RE.test(y))).length}.`,
    `Hypothetical, not the bar: English cells that would pass with every cap 10% higher: ${rows.filter((r) => r.lang === "en" && (r.ok || r.attempts.some(withinLooserCaps))).length}/${rows.filter((r) => r.lang === "en").length}.`,
  ].join("\n");
  const mdFile = arg("md");
  if (mdFile) writeFileSync(mdFile, `${md}\n`);
  console.log(md);
}

/** RichText to the prototype's {term-id|shown} markup. */
function protoRich(rich: RichText): string {
  return rich
    .map((p) => ("term" in p ? `{${p.term}|${p.text}}` : p.text))
    .join("");
}

const CELL_LETTER = { on: "v", off: "m", hot: "a" } as const;
const TAKEAWAY_LABEL = {
  en: { use: "Use it", matters: "Why it matters" },
  vi: { use: "Dùng nó", matters: "Vì sao quan trọng" },
} as const;

/** The prototype's older visual names: bar note is sub, grid cells are letters. */
function protoVisual(v: Visual | null): unknown {
  if (!v) return { kind: "rows", rows: [] };
  if (v.kind === "bars")
    return {
      ...v,
      bars: v.bars.map(({ note, ...b }) => ({ ...b, sub: note })),
    };
  if (v.kind === "grid")
    return {
      ...v,
      cells: v.cells.map((c) => CELL_LETTER[c]).join(""),
      legend: v.legend.map((l) => ({ ...l, state: CELL_LETTER[l.state] })),
    };
  return v;
}

function protoDeck(deck: Deck, ui: Record<string, string>): unknown {
  return {
    ui: {
      ...ui,
      allTerms: ui.allTerms.replace(/\d+/, String(deck.glossary.length)),
    },
    slides: deck.slides.map((s) => ({
      section: s.section,
      kicker: s.kicker,
      title: s.title,
      lede: protoRich(s.lede),
      visual: protoVisual(s.visual),
      idea: protoRich(s.idea),
      use: protoRich(s.takeaway.text),
      useLabel: TAKEAWAY_LABEL[deck.lang][s.takeaway.kind],
    })),
    glossary: deck.glossary.map((g) => ({
      ...g,
      visual: protoVisual(g.visual),
    })),
  };
}

/** Copies the prototype per cell, swapping in the generated decks and this paper's title. */
function render(): void {
  const out = need("out");
  const proto = need("proto");
  const dest = need("dest");
  const runs = readRuns(out);
  const original = readFileSync(path.join(proto, "deck.js"), "utf8");
  const win: { PAPER?: any; INDEX?: any } = {};
  new Function("window", original)(win);
  for (const cell of need("cells").split(",")) {
    const [paper, input] = cell.split(":");
    const decks = Object.fromEntries(
      (["en", "vi"] as const).flatMap((lang) => {
        const deck = runs.find(
          (r) => r.paper === paper && r.input === input && r.lang === lang
        )?.deck;
        return deck ? [[lang, protoDeck(deck, win.PAPER.decks[lang].ui)]] : [];
      })
    );
    if (!decks.en || !decks.vi)
      throw new Error(`${cell}: needs an English and a Vietnamese deck`);
    const target = path.join(dest, `${paper}-${input}`);
    cpSync(proto, target, { recursive: true });
    const app = readFileSync(path.join(target, "app.js"), "utf8");
    writeFileSync(
      path.join(target, "app.js"),
      app
        .replaceAll("U.use + ", "(s.useLabel || U.use) + ")
        .replaceAll("[a-z-]+", "[a-z0-9-]+")
    );
    const title = runs.length ? loadTitle(paper) : paper;
    const ubm = paper === "ubm";
    const video = ubm
      ? win.PAPER.video
      : {
          ...win.PAPER.video,
          poster: "",
          name: "No author video in this render",
          handle: "",
          stats: { en: "", vi: "" },
          quote: { en: null, vi: null },
        };
    const data = {
      ...win.PAPER,
      video,
      models: ubm ? win.PAPER.models : [],
      techniques: ubm ? win.PAPER.techniques : [],
      id: paper,
      title,
      short: title.split(":")[0].slice(0, 40),
      decks,
    };
    writeFileSync(
      path.join(target, "deck.js"),
      `window.PAPER = ${JSON.stringify(data)};\nwindow.INDEX = ${JSON.stringify(win.INDEX ?? [])};\n`
    );
    console.log(target, Object.keys(decks).join(","));
  }
}

function loadTitle(paper: string): string {
  const raw = arg("raw");
  if (!raw) return paper;
  const f =
    paper === "ubm"
      ? path.join(raw, `pwc-${UBM_PWC_ID}.json`)
      : path.join(raw, `hf-${paper}.json`);
  return String(readJson(f).title);
}

/**
 * Evidence size per paper: the whole full text against what section
 * selection keeps, in characters and estimated tokens (4 characters a
 * token). No model call.
 */
function inputs(): void {
  const raw = need("raw");
  const ubmText = ubmTextArg();
  const papers = arg("papers")?.split(",") ?? [...PAPERS];
  const tok = (chars: number) => Math.round(chars / 4);
  for (const id of papers) {
    const p = loadPaper(id, raw, ubmText);
    const ft = p.B.fulltext;
    const whole = ft
      ? JSON.stringify([ft.sections, ft.captions]).length + p.aText.length
      : 0;
    const b = deckEvidence(p.B);
    console.log(
      [
        id,
        `A=${p.aText.length} (~${tok(p.aText.length)} tok)`,
        `whole=${whole} (~${tok(whole)} tok)`,
        `selected=${b.evidence.text.length} (~${tok(b.evidence.text.length)} tok)`,
        `sections=${ft?.sections.map((s) => s.heading).join("; ")}`,
        `captions=${ft?.captions.length}`,
        `grounded=${b.evidence.groundedOn.join("+")}`,
      ].join(" | ")
    );
  }
}

const NUMBER_WORDS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  twenty: 20,
  hundred: 100,
  thousand: 1000,
  half: 0.5,
  quarter: 0.25,
  quarters: 0.75,
  double: 2,
  twice: 2,
  triple: 3,
};

/**
 * Numbers written as words on accepted English decks that the evidence
 * states neither as the word nor as digits. parseDeck reads digits only, so
 * this audit is the check for the rest. "one" is skipped: it is everywhere.
 */
function wordNumbers(): void {
  const out = need("out");
  const raw = need("raw");
  const ubmText = ubmTextArg();
  for (const r of readRuns(out)) {
    if (r.lang !== "en" || !r.deck) continue;
    const p = loadPaper(r.paper, raw, ubmText);
    const evidence = deckEvidence(p[r.input]).evidence.text.toLowerCase();
    const has = (re: RegExp) => re.test(evidence);
    const found = new Set<string>();
    const missing = new Set<string>();
    for (const { text } of deckTextsOf(r.deck))
      for (const w of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
        const value = NUMBER_WORDS[w];
        if (value === undefined) continue;
        found.add(w);
        const digit = String(value).replace(".", "\\.");
        if (
          !has(new RegExp(`\\b${w}\\b`)) &&
          !has(new RegExp(`(^|[^\\d.])${digit}(?![\\d])`))
        )
          missing.add(w);
      }
    console.log(
      `${r.paper} ${r.input}: words ${[...found].join(",") || "-"}; untraced ${[...missing].join(",") || "-"}`
    );
  }
}

/**
 * Reparses the rejected English answers in runs.jsonl with today's parseJson
 * and parseDeck, so a parser change is measured on answers the model already
 * gave, with no model call.
 */
function replay(): void {
  const raw = need("raw");
  const ubmText = ubmTextArg();
  for (const r of readRuns(need("out"))) {
    if (r.lang !== "en") continue;
    const p = loadPaper(r.paper, raw, ubmText);
    const { evidence } = deckEvidence(p[r.input]);
    const now = r.attempts.map((a) => {
      if (a.ok) return "pass";
      if (!a.rejected) return "error";
      try {
        const parsed = parseDeck(parseJson(a.rejected), "en", evidence);
        return parsed.ok ? "pass" : (parsed.reasons[0] ?? "fail").slice(0, 80);
      } catch {
        return "not valid JSON";
      }
    });
    console.log(
      `${r.paper} was ${r.ok ? "pass" : "fail"}; now ${now.join(" / ")}`
    );
  }
}

// scripts/paper-deck-run.ts imports copiedSpans and PRICES; only a direct run reads the command.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const command = process.argv[2];
  if (command === "run") await run();
  else if (command === "inputs") inputs();
  else if (command === "report") report();
  else if (command === "render") render();
  else if (command === "words") wordNumbers();
  else if (command === "replay") replay();
  else {
    console.error(
      "usage: paper-deck-eval.ts run|report|render (see the header)"
    );
    process.exit(1);
  }
}
