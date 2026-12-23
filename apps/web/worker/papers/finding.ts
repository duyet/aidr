/**
 * Writes the picture of a paper's main finding (ALGORITHM.md §10e "Paper
 * finding") in two calls. The first picks the finding and copies a quote for
 * every number; code checks each quote against the paper. The second writes
 * the words in both languages from those quotes. One call for both invented
 * numbers (2026-12-23), and a check that only looks for the number in the
 * text let three models share one real cost, so a number needs a quote that
 * also names its item.
 */
import { looksVietnamese } from "../../src/lib/display-title.js";
import { numberValues } from "../../src/lib/paper-deck.js";
import type {
  Finding,
  FindingBar,
  FindingKind,
  Findings,
} from "../../src/lib/paper-finding.js";
import type { Lang } from "../../src/lib/types.js";
import { EMOJI_RE, FIRST_PERSON_VI, URL_RE } from "../explain/parse.js";
import { callAnyrouter } from "../llm/call.js";
import { parseJson } from "../llm/json.js";
import { fenceUntrusted } from "../llm/prompt-safety.js";
import { TLDR_SLICE_MAX_MS } from "../llm/timeouts.js";
import { parseModels } from "../llm/transport.js";
import type { ChatMessage } from "../llm/types.js";
import { VI_STYLE } from "../llm/vi-style.js";
import { viSystemPrompt } from "../translation-knowledge.js";
import type { Env } from "../types.js";
import { type DeckInput, pickSections } from "./deck.js";

/** Attempts of each of the two calls; the second sees why the first failed. */
export const FINDING_ATTEMPTS = 2;
export const FINDING_TIMEOUT_MS = 120_000;
const FINDING_FIRST_TOKEN_MS = 60_000;
const FINDING_MAX_TOKENS = 8_192;

const TEXT_CAPS = {
  intro: 3_000,
  method: 2_000,
  results: 9_000,
  limits: 2_000,
} as const;
const TABLES_MAX = 8_000;

/** What the first call reads: like the deck's evidence, with more of the results and the tables. */
export function findingEvidence(input: DeckInput): Record<string, string> {
  const out: Record<string, string> = {
    title: input.title,
    abstract: input.abstract,
  };
  if (!input.fulltext) return out;
  const parts = pickSections(input.fulltext.sections, TEXT_CAPS);
  for (const [k, v] of Object.entries(parts)) if (v) out[k] = v;
  let used = 0;
  const tables: string[] = [];
  for (const t of input.fulltext.tables ?? []) {
    if (used + t.length > TABLES_MAX) continue;
    tables.push(t);
    used += t.length;
  }
  if (tables.length) out.tables = tables.join("\n\n");
  return out;
}

// ---- step 1: the finding and its quotes ----------------------------------

interface Quoted {
  name: string;
  quotes: string[];
  main: boolean;
}

export interface FindingPick {
  kind: FindingKind;
  finding: string;
  quote: string;
  limit: string;
  x: string;
  xUnit: string;
  y: string;
  yUnit: string;
  ticks: string[];
  items: (Quoted & { values: number[] })[];
  dots: { total: number; filled: number } | null;
  /** Every quote, the only source of numbers for the words. */
  quotes: string[];
}

type Checked<T> = { ok: true; value: T } | { ok: false; reasons: string[] };

const flat = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.,%]+/gu, " ")
    .trim();

const str = (v: unknown): string =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(str).filter(Boolean) : [];
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.map(rec) : [];

const states = (quote: string, value: number) =>
  (value === 0 && /(?<![\d.,])0(?:\.0+)?(?![\d.,]*\d)/.test(quote)) ||
  numberValues(quote, "en").some((n) => n.values.includes(Math.abs(value)));

/** A quote names an item when it holds one of the name's own words. */
function names(quote: string, name: string): boolean {
  const split = (text: string) =>
    flat(text)
      .split(" ")
      .map((w) => w.replace(/^[.,]+|[.,]+$/g, ""));
  const words = new Set(split(quote));
  return split(name).some(
    (w) => (w.length > 2 || /\d/.test(w)) && words.has(w)
  );
}

const COUNTS: Record<Exclude<FindingKind, "dots">, [number, number]> = {
  scatter: [3, 8],
  bars: [2, 6],
  lines: [1, 2],
};

/** Checks the first answer: every quote is in the paper, and holds its number and its item's name. */
export function checkPick(
  raw: unknown,
  evidence: Record<string, string>
): Checked<FindingPick> {
  const r = rec(raw);
  const reasons: string[] = [];
  const paper = flat(Object.values(evidence).join(" \n "));
  const inPaper = (quote: string, where: string) => {
    const q = flat(quote);
    if (q.length < 6 || !paper.includes(q))
      reasons.push(`${where}: this quote is not in the paper: "${quote}"`);
  };
  const kind = str(r.kind) as FindingKind;
  if (!["scatter", "lines", "dots", "bars"].includes(kind))
    return {
      ok: false,
      reasons: ["kind must be scatter, lines, dots or bars"],
    };
  const finding = str(r.finding);
  const quote = str(r.finding_quote);
  if (!finding) reasons.push("finding missing");
  inPaper(quote, "finding_quote");
  const limit = str(r.limit);
  const limitQuote = str(r.limit_quote);
  if (limit) inPaper(limitQuote, "limit_quote");

  const ticks = strs(r.ticks);
  const items = list(r.items).map((o, i) => {
    const name = str(o.name);
    const at = `item ${i + 1} (${name || "no name"})`;
    const quotes = strs(o.quotes);
    const values = (Array.isArray(o.values) ? o.values : []).filter(
      (v): v is number => typeof v === "number" && Number.isFinite(v)
    );
    if (!name) reasons.push(`${at}: name missing`);
    if (!quotes.length) reasons.push(`${at}: quotes missing`);
    for (const q of quotes) inPaper(q, at);
    const want = kind === "scatter" ? 2 : kind === "lines" ? ticks.length : 1;
    if (values.length !== want)
      reasons.push(`${at}: needs ${want} values, has ${values.length}`);
    for (const v of values)
      if (!quotes.some((q) => states(q, v) && names(q, name)))
        reasons.push(
          `${at}: no quote holds both ${v} and the name; copy the sentence or table row that does, or drop the item`
        );
    return { name, quotes, values, main: o.main === true };
  });
  if (new Set(items.map((i) => i.name)).size !== items.length)
    reasons.push("two items have the same name");

  let dots: FindingPick["dots"] = null;
  const dotQuotes = strs(r.dots_quotes);
  if (kind === "dots") {
    const total = Number(r.total);
    const filled = Number(r.filled);
    if (
      !Number.isInteger(total) ||
      !Number.isInteger(filled) ||
      total < 5 ||
      total > 100 ||
      filled < 0 ||
      filled > total
    )
      reasons.push(
        "dots need whole numbers: total 5 to 100, filled 0 to total"
      );
    else {
      dots = { total, filled };
      for (const q of dotQuotes) inPaper(q, "dots_quotes");
      for (const n of [total, filled])
        if (!dotQuotes.some((q) => states(q, n)))
          reasons.push(`dots: no quote in dots_quotes holds ${n}`);
    }
    if (items.length > 4) reasons.push("dots take at most 4 items");
  } else {
    const [min, max] = COUNTS[kind];
    if (items.length < min || items.length > max)
      reasons.push(`${kind} needs ${min} to ${max} items, has ${items.length}`);
    if (items.filter((i) => i.main).length !== 1)
      reasons.push("exactly one item must have main true");
  }
  if (kind === "lines" && (ticks.length < 3 || ticks.length > 6))
    reasons.push(`lines need 3 to 6 ticks, has ${ticks.length}`);
  if (kind !== "dots" && !str(r.y)) reasons.push("y missing");
  if ((kind === "scatter" || kind === "lines") && !str(r.x))
    reasons.push("x missing");
  if (reasons.length) return { ok: false, reasons };
  return {
    ok: true,
    value: {
      kind,
      finding,
      quote,
      limit,
      x: str(r.x),
      xUnit: str(r.x_unit),
      y: str(r.y),
      yUnit: str(r.y_unit),
      ticks,
      items,
      dots,
      quotes: [
        ...new Set([
          quote,
          ...(limit ? [limitQuote] : []),
          ...dotQuotes,
          ...items.flatMap((i) => i.quotes),
        ]),
      ],
    },
  };
}

export function pickMessages(evidence: Record<string, string>): ChatMessage[] {
  return [
    {
      role: "system",
      content:
        "You find the main result of AI research papers and copy its evidence word for word. Return only strict JSON.",
    },
    {
      role: "user",
      content: `Find the one result a curious reader should remember from this paper, and the picture that makes it visible.

1. "finding": the main result as one plain sentence. Not the topic and not a side result: what the title and abstract are about. "finding_quote": the sentence of the paper that says it.
2. "limit": where the result stops: what still fails, or what was not tested, with "limit_quote". The size of the test alone is not a limit. Leave both "" when the paper states none.
3. "kind": the picture.
- "scatter": several methods, each with a cost (or time, or size) and a result. Shows better for less. 3 to 8 items, "values": [x, y], where x is the cost.
- "lines": a result that changes along an ordered scale such as difficulty, size or resolution. Shows a gap that grows, a peak or a turn. "ticks": 3 to 6 names of the scale, in order; 1 or 2 items, one value per tick.
- "dots": so many out of a small total you can count, 5 to 100 things. "total", "filled" and "dots_quotes". When the paper also gives one number per type of thing (such as a success rate per kind of task), add 2 to 4 items for that split, one value each, all in the same unit; else "items": [].
- "bars": one number per method, 2 to 6 items, one value each.
Take the first kind the paper has numbers for that shows the finding itself. If no number in the paper shows a finding, return {"kind":"none"}.
4. "x" and "y": what each axis measures, with "x_unit" and "y_unit" ("%", "USD", "hours", or ""). For dots, "y" is what the split measures.
5. "items": each has "name" (as the paper writes it), "values", "quotes" and "main". "main" is true for exactly one item: the one the finding is about. All values on one axis measure the same thing, on the same test, in the same unit.

Quotes are copied letter for letter from the text below: a whole sentence, or a whole table row as written, with its bars. For every value, one quote of that item must hold both the number and the item's name. Never compute, round, guess or read a number off a figure. Leave an item out when no quote holds its number.

${fenceUntrusted("paper", evidence)}

Respond with strict JSON only: {"finding":"","finding_quote":"","limit":"","limit_quote":"","kind":"scatter","x":"","x_unit":"","y":"","y_unit":"","ticks":[],"total":0,"filled":0,"dots_quotes":[],"items":[{"name":"","values":[0,0],"quotes":[""],"main":false}]}`,
    },
  ];
}

// ---- step 2: the words ---------------------------------------------------

export const FINDING_CAPS = {
  title: 64,
  caption: 170,
  axis: 40,
  unit: 12,
  name: 26,
  tick: 18,
  says: 110,
} as const;
const VI_SCALE = 1.25;
/** Models miscount by a few letters, and the layout has room for them. */
const CAP_SLACK = 1.15;
type Cap = keyof typeof FINDING_CAPS;

const COLOUR_RE =
  /(?<![\p{L}])(?:màu|colou?r(?:ed|s)?|red|blue|green|orange|yellow|gr[ae]y)(?![\p{L}])/iu;

function buildOne(
  raw: unknown,
  pick: FindingPick,
  lang: Lang,
  reasons: string[]
): Finding {
  const r = rec(raw);
  const known = new Set(
    pick.quotes.flatMap((q) => numberValues(q, "en").flatMap((n) => n.values))
  );
  const text = (value: unknown, cap: Cap, where: string, need = true) => {
    const out = str(value);
    const asked = FINDING_CAPS[cap] * (lang === "vi" ? VI_SCALE : 1);
    const max = Math.round(asked * CAP_SLACK);
    if (!out) {
      if (need) reasons.push(`${lang} ${where} missing`);
      return "";
    }
    if (out.length > max)
      reasons.push(
        `${lang} ${where} is ${out.length} characters, cap ${max}: "${out}"`
      );
    for (const n of numberValues(out, lang))
      if (!n.values.some((v) => known.has(v)) && !inNames(out, pick))
        reasons.push(`${lang} ${where} states ${n.token}, which no quote does`);
    if (COLOUR_RE.test(out))
      reasons.push(`${lang} ${where} names a colour; the drawing has its own`);
    if (URL_RE.test(out) || EMOJI_RE.test(out))
      reasons.push(`${lang} ${where} has a URL or an emoji`);
    if (lang === "vi" && FIRST_PERSON_VI.test(out))
      reasons.push(`vi ${where} is in the first person`);
    return out;
  };
  const title = text(r.title, "title", "title");
  const caption = text(r.caption, "caption", "caption");
  if (lang === "vi")
    for (const [where, t] of [
      ["title", title],
      ["caption", caption],
    ])
      if (t && !looksVietnamese(t))
        reasons.push(`vi ${where} is not Vietnamese`);
  // "OpenCUA-72B [ 43 ]": the number points at a reference list the reader does not have.
  const names = strs(r.names).map((n) =>
    n.replace(/\s*\[\s*\d+(?:\s*,\s*\d+)*\s*\]/g, "")
  );
  if (names.length !== pick.items.length)
    reasons.push(
      `${lang} names has ${names.length} entries, needs ${pick.items.length}`
    );
  if (new Set(names).size !== names.length)
    reasons.push(`${lang} names repeats an entry`);
  const label = (i: number) => text(names[i], "name", `name ${i + 1}`);
  const unit = (v: unknown, from: string, where: string) =>
    from ? text(v, "unit", where) : "";
  const y = () => ({
    label: text(r.y, "axis", "y"),
    unit: unit(r.y_unit, pick.yUnit, "y_unit"),
  });
  const bars = (): FindingBar[] =>
    pick.items.map((it, i) => ({
      label: label(i),
      value: it.values[0],
      ...(it.main ? { main: true } : {}),
    }));
  switch (pick.kind) {
    case "scatter":
      return {
        kind: "scatter",
        title,
        caption,
        x: {
          label: text(r.x, "axis", "x"),
          unit: unit(r.x_unit, pick.xUnit, "x_unit"),
        },
        y: y(),
        points: pick.items.map((it, i) => ({
          label: label(i),
          x: it.values[0],
          y: it.values[1],
          ...(it.main ? { main: true } : {}),
        })),
      };
    case "lines": {
      const ticks = strs(r.ticks);
      if (ticks.length !== pick.ticks.length)
        reasons.push(
          `${lang} ticks has ${ticks.length} entries, needs ${pick.ticks.length}`
        );
      return {
        kind: "lines",
        title,
        caption,
        x: {
          label: text(r.x, "axis", "x"),
          ticks: ticks.map((t, i) => text(t, "tick", `tick ${i + 1}`)),
        },
        y: y(),
        series: pick.items.map((it, i) => ({
          label: label(i),
          values: it.values,
          ...(it.main ? { main: true } : {}),
        })),
      };
    }
    case "bars":
      return { kind: "bars", title, caption, y: y(), bars: bars() };
    case "dots":
      return {
        kind: "dots",
        title,
        caption,
        total: pick.dots?.total ?? 0,
        filled: pick.dots?.filled ?? 0,
        says: text(r.says, "says", "says"),
        split: pick.items.length
          ? {
              ...y(),
              bars: bars().map(({ label: l, value }) => ({ label: l, value })),
            }
          : null,
      };
  }
}

/** A number inside a method or scale name ("GPT-6", "L3") is a name, not a claim. */
function inNames(text: string, pick: FindingPick): boolean {
  const t = flat(text);
  return [...pick.items.map((i) => i.name), ...pick.ticks].some(
    (n) =>
      /\d/.test(n) &&
      flat(n)
        .split(" ")
        .some((w) => /\d/.test(w) && t.split(" ").includes(w))
  );
}

/** Puts the words on the checked numbers, in both languages, or says what is wrong. */
export function buildFindings(
  raw: unknown,
  pick: FindingPick
): Checked<Findings> {
  const r = rec(raw);
  const reasons: string[] = [];
  const value = {
    en: buildOne(r.en, pick, "en", reasons),
    vi: buildOne(r.vi, pick, "vi", reasons),
  };
  return reasons.length ? { ok: false, reasons } : { ok: true, value };
}

const PICTURE: Record<FindingKind, string> = {
  scatter:
    "a chart with one dot per method: cost to the right, result upwards. The main dot stands out.",
  lines:
    "a chart with one line per method along the scale. The main line stands out.",
  dots: "one dot per thing, filled for each success. When there are items, a bar for each one below.",
  bars: "one bar per method. The main bar stands out.",
};

export function wordsMessages(
  system: string,
  pick: FindingPick
): ChatMessage[] {
  const c = FINDING_CAPS;
  const vi = (n: number) => Math.round(n * VI_SCALE);
  const axes = pick.kind === "scatter" || pick.kind === "lines";
  const split = pick.items.length > 0;
  /** Only the fields this picture has; the rest would invite made-up words. */
  const fields = [
    `"title": the result, said the way you would tell a friend. It must be true of the picture on its own. Max ${c.title} characters (vi ${vi(c.title)}).`,
    `"caption": one or two short sentences: what to look at, then the limit in plain words when there is one. Name only methods that are in the items. Max ${c.caption} (vi ${vi(c.caption)}).`,
    axes &&
      `"x": what the scale to the right measures, without the unit. Max ${c.axis} (vi ${vi(c.axis)}).`,
    pick.kind === "scatter" &&
      pick.xUnit &&
      `"x_unit": its unit, max ${c.unit}.`,
    split &&
      `"y": what the numbers measure, without the unit. Max ${c.axis} (vi ${vi(c.axis)}).`,
    split && pick.yUnit && `"y_unit": their unit, max ${c.unit}.`,
    pick.kind === "lines" &&
      `"ticks": the ${pick.ticks.length} names of the scale in the same order, max ${c.tick} each (vi ${vi(c.tick)}).`,
    pick.kind === "dots" &&
      `"says": what one filled dot means. Max ${c.says} (vi ${vi(c.says)}).`,
    split &&
      `"names": the ${pick.items.length} item names in the same order, max ${c.name} each (vi ${vi(c.name)}). Keep a well-known model or method name; for a type of task, or a name only the paper's authors know, say what it is. When the facts do not say what a name means, keep the name.`,
  ].filter(Boolean);
  return [
    { role: "system", content: system },
    {
      role: "user",
      content: `Write the words around one picture of a research paper's result, in English ("en") and in Vietnamese ("vi"). The reader is curious, 15 years old, and has never read a paper. The app draws the picture itself: ${PICTURE[pick.kind]}

Facts, all checked against the paper. Use nothing else: no other number, cause or limit.
${fenceUntrusted("finding", {
  finding: pick.finding,
  limit: pick.limit,
  x: pick.x,
  x_unit: pick.xUnit,
  y: pick.y,
  y_unit: pick.yUnit,
  ...(pick.ticks.length ? { ticks: pick.ticks } : {}),
  ...(pick.dots ?? {}),
  items: pick.items.map((i) => ({
    name: i.name,
    values: i.values,
    main: i.main,
  })),
  quotes: pick.quotes,
})}

Each language has these fields:
- ${fields.join("\n- ")}

Rules: everyday words. Say what an expert word does instead of using it. Never name a colour. No hype. Third person. Vietnamese is written fresh, not translated word by word, with full accents and Vietnamese number style ("37,5%"); each language states only numbers from the quotes.

Respond with strict JSON only: {"en":{},"vi":{}}`,
    },
  ];
}

// ---- the calls -----------------------------------------------------------

export interface FindingRun {
  findings: Findings | null;
  /** The paper has no number that shows a finding: no picture, and no retry. */
  none: boolean;
  calls: number;
  tokens: number;
  model: string | null;
  reason: string | null;
}

async function ask<T>(
  env: Env,
  messages: ChatMessage[],
  check: (raw: unknown) => Checked<T>,
  run: FindingRun
): Promise<T | null> {
  let sent = messages;
  for (let n = 1; n <= FINDING_ATTEMPTS; n++) {
    run.calls++;
    try {
      const result = await callAnyrouter(env, sent, {
        json: true,
        modelSpec: parseModels(env.ANYROUTER_PAPER_DECK_MODEL).join(","),
        task: "paper-deck",
        sensitive: true,
        timeoutMs: FINDING_TIMEOUT_MS,
        maxSliceMs: Math.max(TLDR_SLICE_MAX_MS, FINDING_TIMEOUT_MS),
        firstTokenMs: FINDING_FIRST_TOKEN_MS,
        maxTokens: FINDING_MAX_TOKENS,
      });
      run.model = result.model;
      run.tokens += (result.promptTokens ?? 0) + (result.completionTokens ?? 0);
      let checked: Checked<T>;
      try {
        checked = check(parseJson(result.content));
      } catch {
        checked = { ok: false, reasons: ["not valid JSON"] };
      }
      if (checked.ok) return checked.value;
      if (run.none) return null;
      run.reason = checked.reasons.slice(0, 3).join("; ");
      sent = [
        messages[0],
        {
          role: "user",
          content: `${messages[1].content}

Your previous answer was rejected:
- ${checked.reasons.slice(0, 12).join("\n- ")}

Previous answer:
${result.content}

Fix what the reasons name and return the whole JSON again. When the evidence for the picture is not there, pick another kind or drop the item; never adjust a quote or a number to pass.`,
        },
      ];
    } catch (error) {
      run.reason = error instanceof Error ? error.message : String(error);
    }
  }
  return null;
}

/** The finding of one paper in both languages, or why there is none. */
export async function writeFindings(
  env: Env,
  input: DeckInput
): Promise<FindingRun> {
  const run: FindingRun = {
    findings: null,
    none: false,
    calls: 0,
    tokens: 0,
    model: null,
    reason: null,
  };
  const evidence = findingEvidence(input);
  const pick = await ask(
    env,
    pickMessages(evidence),
    (raw) => {
      if (rec(raw).kind === "none") {
        run.none = true;
        return { ok: false, reasons: [] };
      }
      return checkPick(raw, evidence);
    },
    run
  );
  if (!pick) {
    if (run.none) run.reason = "no number shows a finding";
    return run;
  }
  const system = await viSystemPrompt(
    env,
    VI_STYLE,
    `${input.title}\n${input.abstract}`
  );
  run.findings = await ask(
    env,
    wordsMessages(system, pick),
    (raw) => buildFindings(raw, pick),
    run
  );
  if (run.findings) run.reason = null;
  return run;
}
