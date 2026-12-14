/**
 * Writes a paper deck (DESIGN.md §8): one English call that returns a Deck
 * with plain strings and term marks, then one Vietnamese call that rewrites
 * the accepted English deck. Each language gets at most two attempts; the
 * second one sees why the first was rejected.
 */
import {
  DECK_CAPS,
  DECK_SLIDES,
  DECK_TERMS,
  type Deck,
  type DeckEvidence,
  type DeckParse,
  deckTexts,
  parseDeck,
  type RichText,
  richPlain,
  type SourceKind,
  VI_CAP_SCALE,
} from "../../src/lib/paper-deck.js";
import {
  EMOJI_RE,
  FIRST_PERSON_EN,
  FIRST_PERSON_VI,
  URL_RE,
} from "../explain/parse.js";
import { callAnyrouter } from "../llm/call.js";
import { parseJson } from "../llm/json.js";
import { fenceUntrusted } from "../llm/prompt-safety.js";
import { TLDR_SLICE_MAX_MS } from "../llm/timeouts.js";
import { parseModels } from "../llm/transport.js";
import type { ChatMessage } from "../llm/types.js";
import { VI_STYLE } from "../llm/vi-style.js";
import { draftIssuesByCheck } from "../translation-draft-check.js";
import {
  type KnowledgeRule,
  loadActiveRules,
  viSystemPrompt,
} from "../translation-knowledge.js";
import type { Env } from "../types.js";

export const DECK_ATTEMPTS = 2;
const DECK_MAX_TOKENS = 16_384;
export const DECK_TIMEOUT_MS = 240_000;
/** Free models queue before their first token: at 35s (the TL;DR budget) every muse-ember and nemotron deck call timed out on 2026-12-14. */
const DECK_FIRST_TOKEN_MS = 120_000;

/** What one paper's sources say, before the caps. Full text is prompt-only: never stored, never quoted. */
export interface DeckInput {
  title: string;
  abstract: string;
  hf: { aiSummary: string | null; keywords: string[] } | null;
  pwc: { tldr: string | null; methods: string[] } | null;
  x: { handle: string; isAuthor: boolean; thread: string[] } | null;
  fulltext: {
    sections: { heading: string; text: string }[];
    captions: string[];
  } | null;
}

/** Evidence caps in characters, DESIGN.md §8. */
export const EVIDENCE_CAPS = {
  thread: 3_000,
  intro: 2_000,
  method: 6_000,
  results: 4_000,
  limits: 2_000,
  captions: 3_000,
  total: 28_000,
} as const;

type FullTextPart = "intro" | "method" | "results" | "limits";

const PART_RE: [FullTextPart, RegExp][] = [
  [
    "limits",
    /limitation|discussion|future|challenge|broader impact|conclusion/i,
  ],
  [
    "results",
    /result|experiment|evaluation|benchmark|ablation|analysis|performance/i,
  ],
  ["intro", /introduction|overview|motivation/i],
  [
    "method",
    /method|approach|model|architecture|framework|design|training|pipeline|system|preliminar|data/i,
  ],
];

function cut(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const end = flat.lastIndexOf(" ", max);
  return flat.slice(0, end > max * 0.8 ? end : max);
}

/** Sorts sections into the four parts §8 budgets for, by heading, and cuts each to its cap. */
export function pickSections(
  sections: { heading: string; text: string }[]
): Record<FullTextPart, string> {
  const parts: Record<FullTextPart, string[]> = {
    intro: [],
    method: [],
    results: [],
    limits: [],
  };
  for (const s of sections) {
    if (
      /related work|background|acknowledg|reference|appendix|abbreviation/i.test(
        s.heading
      )
    )
      continue;
    if (parts.limits.some((p) => /^[^.]*conclusion/i.test(p))) break;
    const part = PART_RE.find(([, re]) => re.test(s.heading))?.[0] ?? "method";
    parts[part].push(`${s.heading}. ${s.text}`);
  }
  return {
    intro: cut(parts.intro.join(" "), EVIDENCE_CAPS.intro),
    method: cut(parts.method.join(" "), EVIDENCE_CAPS.method),
    results: cut(parts.results.join(" "), EVIDENCE_CAPS.results),
    limits: cut(parts.limits.join(" "), EVIDENCE_CAPS.limits),
  };
}

/** The payload the prompt fences, and the evidence parseDeck traces numbers against. */
export function deckEvidence(input: DeckInput): {
  payload: Record<string, unknown>;
  evidence: DeckEvidence;
} {
  const payload: Record<string, unknown> = {
    title: input.title,
    abstract: input.abstract,
  };
  const groundedOn: SourceKind[] = [];
  if (input.hf) {
    groundedOn.push("hf");
    if (input.hf.aiSummary) payload.hf_summary = input.hf.aiSummary;
    if (input.hf.keywords.length) payload.hf_keywords = input.hf.keywords;
  }
  if (input.pwc) {
    groundedOn.push("pwc");
    if (input.pwc.tldr) payload.pwc_tldr = input.pwc.tldr;
    if (input.pwc.methods.length) payload.pwc_methods = input.pwc.methods;
  }
  if (input.x) {
    groundedOn.push("x");
    payload.author_post = {
      by: input.x.handle + (input.x.isAuthor ? " (an author)" : " (the lab)"),
      text: cut(input.x.thread.join("\n\n"), EVIDENCE_CAPS.thread),
    };
  }
  if (input.fulltext) {
    groundedOn.push("fulltext");
    const parts = pickSections(input.fulltext.sections);
    payload.paper_text = parts;
    payload.figure_captions = cut(
      input.fulltext.captions.join(" | "),
      EVIDENCE_CAPS.captions
    );
    const over = JSON.stringify(payload).length - EVIDENCE_CAPS.total;
    if (over > 0)
      parts.method = cut(parts.method, Math.max(0, parts.method.length - over));
  }
  return { payload, evidence: { text: JSON.stringify(payload), groundedOn } };
}

const capsLine = (scale: number) =>
  Object.entries(DECK_CAPS)
    .map(([k, v]) => `${k} ${Math.round(v * scale)}`)
    .join(", ");

/** Length targets 15% under each cap. Alone they did not stop overshoot (unit1-results.md, run 2); the retry that quotes the long text does. */
const targetsLine = (scale: number) =>
  (
    [
      "kicker",
      "title",
      "lede",
      "idea",
      "takeaway",
      "caption",
      "short",
      "inPaper",
    ] as const
  )
    .map((k) => {
      const chars = Math.round(DECK_CAPS[k] * scale * 0.85);
      return `${k} about ${chars} characters (${Math.max(2, Math.floor(chars / 7))} words)`;
    })
    .join(", ");

const VISUAL_GUIDE = `Five visual kinds. Every slide has exactly one. Pick the kind that shows that slide's point:
- compare: two boxes side by side, before and after, or baseline and method.
  {"kind":"compare","caption":"...","left":{"label":"Before","text":"...","big":"5 silos","tone":"bad"},"right":{"label":"This paper","text":"...","big":"1 model","tone":"good"}}
- flow: stages in order; one node per stage draws numbered steps, several nodes in a stage draw a fan. 2 to 5 stages, 1 to 5 nodes a stage, at most 12 nodes.
  {"kind":"flow","caption":"...","stages":[[{"label":"Cut","detail":"..."}],[{"label":"Embed","detail":"...","tone":"accent"}],[{"label":"Encode"}]]}
- rows: 2 to 5 tagged rows for parts, limits, facts or uses, with an optional footer.
  {"kind":"rows","caption":"...","rows":[{"tag":"Data","text":"...","tone":"plain"},{"tag":"Cost","text":"...","tone":"bad"}],"footer":{"text":"...","tone":"accent"}}
- bars: 2 to 6 comparable numbers on one axis, each value between 0 and max. Only numbers the sources state.
  {"kind":"bars","caption":"...","unit":"%","max":100,"bars":[{"label":"Baseline","value":61.2},{"label":"This paper","value":73.4,"note":"...","highlight":true}]}
- grid: a picture of tokens, patches, a mask or attention. At most 64 cells, whole rows of cols cells; each cell is "on", "off" or "hot"; every state used appears in the legend (1 to 3 entries).
  {"kind":"grid","caption":"...","cols":8,"cells":["on","off","hot","on","on","off","on","on"],"legend":[{"state":"on","label":"..."},{"state":"off","label":"..."},{"state":"hot","label":"..."}]}
tone is one of plain, accent, good, bad.`;

export function englishDeckPrompt(input: DeckInput): {
  messages: ChatMessage[];
  evidence: DeckEvidence;
} {
  const { payload, evidence } = deckEvidence(input);
  const user = `Explain this research paper to a curious engineer who has not read it, as a deck of ${DECK_SLIDES.min} to ${DECK_SLIDES.max} slides with a glossary. Use only what the sources below say.

Slides, in this order, each section at most once: big-picture (always first), problem, method, trick, result, limits, use. Skip a section the sources cannot fill.
Each slide, with "visual" written first:
- "section": one of the sections above.
- "visual": one diagram (kinds below). Write it first, then the words around it.
- "kicker": the section as a short label, such as "The big picture" or "The training trick".
- "title": the slide's point in a few words.
- "lede": two short sentences that set up the diagram.
- "idea": the one idea a reader should keep.
- "takeaway": {"kind":"use","text":"..."} when a reader could act on it, else {"kind":"matters","text":"..."} for why it matters.

${VISUAL_GUIDE}
Use at least 3 different visual kinds across the slides, and no kind more than 3 times.

Glossary: ${DECK_TERMS.min} to ${DECK_TERMS.max} terms a reader may not know. Each term:
- "id": kebab case, such as "masked-autoencoder".
- "term": the name.
- "short": what it is, in general (the back of a flash card).
- "inPaper": how this paper uses it.
- "visual": a small diagram of the same five kinds, or null.
- "marks": short noun phrases of 1 to 4 words, never a sentence, copied letter for letter from a slide's lede, idea or takeaway, that should open this term. Write each term itself, exactly as in "term", into at least one lede, idea or takeaway.

Length. Write to these targets: ${targetsLine(1)}. Hard caps in characters, counted after trimming: ${capsLine(1)}. label covers labels of boxes, sides and nodes; detail covers flow details; sideText the text of a compare side; rowText rows and footers; legend the grid legend labels. One field over its cap rejects the whole deck, so stay at the targets.

Every row, compare side and footer has a "tone": plain, accent, good or bad.

Rules:
- Never write a number, percentage, size, count or date the sources do not state, and copy each number as written. Bar values too. If unsure, leave the number out.
- Keep model, dataset, benchmark and method names exactly as written.
- Write in your own words. Never copy a sentence from the sources.
- Third person: "the authors". No hype words. Plain English.
- A takeaway of kind "use" must follow from the sources, not invent advice.

${fenceUntrusted("paper", payload)}

Respond with strict JSON only: {"slides":[{"section":"...","visual":{...},"kicker":"...","title":"...","lede":"...","idea":"...","takeaway":{"kind":"use","text":"..."}}],"glossary":[{"id":"...","term":"...","short":"...","inPaper":"...","visual":null,"marks":["..."]}]}`;
  return {
    messages: [
      {
        role: "system",
        content:
          "You write short, exact explainers of AI research papers as typed JSON. Return only strict JSON.",
      },
      { role: "user", content: user },
    ],
    evidence,
  };
}

/** A parsed deck back in the shape the model writes: plain strings, marks per term. */
export function rawDeck(deck: Deck): unknown {
  const marks = new Map<string, Set<string>>();
  const plain = (rich: RichText) => {
    for (const p of rich)
      if ("term" in p)
        marks.set(p.term, (marks.get(p.term) ?? new Set()).add(p.text));
    return richPlain(rich);
  };
  const slides = deck.slides.map((s) => ({
    section: s.section,
    visual: s.visual,
    kicker: s.kicker,
    title: s.title,
    lede: plain(s.lede),
    idea: plain(s.idea),
    takeaway: { kind: s.takeaway.kind, text: plain(s.takeaway.text) },
  }));
  return {
    slides,
    glossary: deck.glossary.map((g) => ({
      id: g.id,
      term: g.term,
      short: g.short,
      inPaper: g.inPaper,
      visual: g.visual,
      marks: [...(marks.get(g.id) ?? [])],
    })),
  };
}

/** Keys whose values are identifiers or layout, never prose. */
const IDENT_KEYS = new Set([
  "section",
  "kind",
  "tone",
  "state",
  "id",
  "cells",
  "marks",
]);

/** Every translatable string of a raw deck by its path, such as "slides.2.visual.rows.0.text". */
export function deckStrings(
  node: unknown,
  path = "",
  out: Record<string, string> = {}
): Record<string, string> {
  const at = (key: string | number) => (path ? `${path}.${key}` : String(key));
  if (typeof node === "string") {
    if (path) out[path] = node;
  } else if (Array.isArray(node)) {
    node.forEach((v, i) => {
      deckStrings(v, at(i), out);
    });
  } else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node))
      if (!IDENT_KEYS.has(k)) deckStrings(v, at(k), out);
  }
  return out;
}

/** Sets the string at a deckStrings path, such as "slides.2.visual.rows.0.text". */
function setPath(raw: unknown, path: string, text: string): void {
  const keys = path.split(".");
  let node = raw as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) node = node[k] as Record<string, unknown>;
  node[keys[keys.length - 1]] = text;
}

/**
 * The English deck with its strings swapped for the translation. The
 * skeleton (sections, kinds, tones, values, cells, ids) is copied from the
 * English deck, so the Vietnamese one cannot drift from it.
 */
export function translatedRawDeck(
  en: Deck,
  answer: unknown
): { raw: unknown; missing: string[] } {
  const raw = structuredClone(rawDeck(en)) as {
    glossary: { id: string; marks: string[] }[];
  };
  const a = (answer && typeof answer === "object" ? answer : {}) as {
    strings?: Record<string, unknown>;
    marks?: Record<string, unknown>;
  };
  const missing: string[] = [];
  for (const path of Object.keys(deckStrings(raw))) {
    const text = a.strings?.[path];
    if (typeof text !== "string" || !text.trim()) {
      missing.push(path);
      continue;
    }
    setPath(raw, path, text);
  }
  for (const term of raw.glossary) {
    const marks = a.marks?.[term.id];
    term.marks = Array.isArray(marks)
      ? marks.filter((m): m is string => typeof m === "string")
      : [];
  }
  return { raw, missing };
}

export function vietnameseDeckPrompt(input: DeckInput, en: Deck): string {
  const raw = rawDeck(en) as { glossary: { id: string; term: string }[] };
  return `Translate this English paper deck into Vietnamese for Vietnamese engineers, following the house style above. Say each point the way a Vietnamese tech writer would, never word by word. Keep the house English terms (foundation model, token, benchmark, embedding and the others the style names) and every model, dataset, benchmark and method name as written.

"strings" below maps each place in the deck to its English text; the last part of a key names the field. Return every key once, with its Vietnamese text, and no other key. Labels and tags stay short.

Then "marks": for each term id, 1 to 4 word phrases copied letter for letter from your Vietnamese lede, idea or takeaway strings (keys ending in .lede, .idea or .takeaway.text) that should open that term. Write each term, in Vietnamese or as the kept English name, into at least one of those strings. Term ids: ${raw.glossary.map((g) => `${g.id} (${g.term})`).join(", ")}.

Numbers follow Vietnamese press style ("55,4%", "2,5 tỷ USD") and state only what the English text states.

Length. Write to these targets: ${targetsLine(VI_CAP_SCALE)}. Hard caps in characters: ${capsLine(VI_CAP_SCALE)}. One field over its cap rejects the whole deck.

${fenceUntrusted("paper", { title: input.title, abstract: input.abstract })}

${JSON.stringify({ strings: deckStrings(raw) })}

Respond with strict JSON only: {"strings":{"slides.0.kicker":"..."},"marks":{"term-id":["..."]}}`;
}

type Text = { title: string; summary: string };

/** Paths the slide and term pairs of vietnameseDraftIssues read as a title and a summary. */
const PAIRED_PATH_RE =
  /^(?:slides\.\d+\.(?:title|lede|idea|takeaway\.text)|glossary\.\d+\.(?:short|inPaper))$/;

/** Checks that judge a headline, not a label. */
const HEADLINE_CHECKS = new Set(["echo", "titleCase"]);

/**
 * The house Vietnamese draft checks, per slide, per term and on every other
 * string a reader sees (kickers, diagram labels and captions, term names).
 * length and repeat stay off: they are tuned for news cards. A label or a
 * term name is not a headline, so echo and titleCase never judge it: the
 * prompt keeps method names in English, and echo rejected them
 * (unit1-results.md, run 4).
 */
export function vietnameseDraftIssues(
  en: Deck,
  vi: Deck,
  rules: KnowledgeRule[]
): string[] {
  const pairs: [string, Text, Text][] = [];
  const slideText = (s: Deck["slides"][number]) =>
    [richPlain(s.lede), richPlain(s.idea), richPlain(s.takeaway.text)].join(
      " "
    );
  en.slides.forEach((s, i) => {
    const v = vi.slides[i];
    if (v)
      pairs.push([
        `slide ${i + 1}`,
        { title: s.title, summary: slideText(s) },
        { title: v.title, summary: slideText(v) },
      ]);
  });
  en.glossary.forEach((g, i) => {
    const v = vi.glossary[i];
    if (v)
      pairs.push([
        `term ${g.id}`,
        { title: "", summary: `${g.short} ${g.inPaper}` },
        { title: "", summary: `${v.short} ${v.inPaper}` },
      ]);
  });
  const labels: [string, Text, Text][] = [];
  const viStrings = deckStrings(rawDeck(vi));
  for (const [path, text] of Object.entries(deckStrings(rawDeck(en)))) {
    const v = viStrings[path];
    if (v !== undefined && !PAIRED_PATH_RE.test(path))
      labels.push([
        path,
        { title: "", summary: text },
        { title: "", summary: v },
      ]);
  }
  const issues = (pair: [string, Text, Text], skip: Set<string>) =>
    Object.entries(draftIssuesByCheck(pair[1], pair[2], rules, false)).flatMap(
      ([check, found]) =>
        skip.has(check) ? [] : found.map((i) => `${pair[0]} ${check}: ${i}`)
    );
  return [
    ...pairs.flatMap((p) => issues(p, new Set())),
    ...labels.flatMap((p) => issues(p, HEADLINE_CHECKS)),
  ];
}

/**
 * The voice checks of Explain (worker/explain/parse.ts) on every string a
 * reader sees: no first person, URL or emoji. Its advice check is left out
 * because a "use" takeaway is advice by design.
 */
export function deckVoiceIssues(deck: Deck): string[] {
  const first = deck.lang === "vi" ? FIRST_PERSON_VI : FIRST_PERSON_EN;
  return deckTexts(deck).flatMap(({ where, text }) => [
    ...(first.test(text)
      ? [`${where} is in the first person; write about the authors`]
      : []),
    ...(URL_RE.test(text) ? [`${where} has a URL`] : []),
    ...(EMOJI_RE.test(text) ? [`${where} has an emoji`] : []),
  ]);
}

export interface DeckAttempt {
  ok: boolean;
  reasons: string[];
  error: string | null;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  hitMaxTokens: boolean;
  ms: number;
  /** The model's answer when it was rejected, for the eval; never the prompt. */
  rejected: string | null;
}

export interface DeckRun {
  deck: Deck | null;
  attempts: DeckAttempt[];
}

const ENGLISH_RETRY =
  "Fix only what the reasons name and keep every other field exactly as it was. Rewrite each quoted text that is over its cap to well under the cap, dropping a clause rather than a fact. For a term whose marks are not found, write the term exactly into a lede, idea or takeaway, or drop it from the glossary while at least 6 terms remain. Return the whole corrected deck as strict JSON.";

const VIETNAMESE_RETRY =
  'Fix only what the reasons name and keep every other string exactly as it was. "slide N" in a reason is the keys under "slides.(N-1)", and "term X" is the glossary entry with id X. Rewrite each quoted text that is over its cap to well under the cap, dropping a clause rather than a fact. For a term whose marks are not found, write the term into one of those lede, idea or takeaway strings and mark it. Return the full {"strings","marks"} object again, with every key, as strict JSON.';

const CAP_REASON_RE =
  /^.+ is (\d+) chars, cap (\d+): cut at least \d+ chars from "(.*)"$/s;

/** How a language's answer exposes its strings by path, and how one is replaced. */
interface AnswerFields {
  strings(answer: unknown): Record<string, string>;
  patch(answer: unknown, path: string, text: string): void;
}

/**
 * The fields to shorten when every reason is a cap, by path, or null when a
 * reason is anything else or its text is not found. A full-deck retry
 * rewrote fields that had passed and broke them (2026-12-14: 04464, 13700,
 * 05701), so a deck that is only too long gets these fields rewritten alone.
 */
function capOnlyFields(
  answer: unknown,
  reasons: string[],
  fields: AnswerFields
): { path: string; cap: number; text: string }[] | null {
  const strings = Object.entries(fields.strings(answer));
  const out: { path: string; cap: number; text: string }[] = [];
  for (const reason of reasons) {
    const m = CAP_REASON_RE.exec(reason);
    if (!m) return null;
    const hits = strings.filter(
      ([, v]) => v.replace(/\s+/g, " ").trim() === m[3]
    );
    if (!hits.length) return null;
    for (const [path] of hits)
      if (!out.some((o) => o.path === path))
        out.push({ path, cap: Number(m[2]), text: m[3] });
  }
  return out.length ? out : null;
}

function shortenMessages(
  system: ChatMessage,
  over: { path: string; cap: number; text: string }[]
): ChatMessage[] {
  return [
    system,
    {
      role: "user",
      content: `Each text below is over its length cap in characters. Rewrite each one shorter, in the same language, keeping its meaning, every number and every model, method or term name it contains; drop a clause rather than a fact. Aim for the target.

${over.map((o) => `- ${o.path} (cap ${o.cap}, target ${Math.floor(o.cap * 0.85)}): ${JSON.stringify(o.text)}`).join("\n")}

Respond with strict JSON only: {"strings":{"${over[0].path}":"..."}} with exactly these keys.`,
    },
  ];
}

function retryMessages(
  messages: ChatMessage[],
  content: string,
  reasons: string[],
  note: string
): ChatMessage[] {
  return [
    messages[0],
    {
      role: "user",
      content: `${messages[1].content}

Your previous answer was rejected:
- ${reasons.slice(0, 20).join("\n- ")}

Previous answer:
${content}

${note}`,
    },
  ];
}

async function attemptLoop(
  env: Env,
  messages: ChatMessage[],
  parse: (raw: unknown) => DeckParse,
  retryNote: string,
  fields: AnswerFields
): Promise<DeckRun> {
  const attempts: DeckAttempt[] = [];
  let sent = messages;
  /** The rejected answer whose over-cap fields the next attempt rewrites. */
  let shortening: { answer: unknown; paths: string[] } | null = null;
  let chain = parseModels(env.ANYROUTER_PAPER_DECK_MODEL);
  for (let n = 1; n <= DECK_ATTEMPTS; n++) {
    const started = Date.now();
    try {
      const result = await callAnyrouter(env, sent, {
        json: true,
        modelSpec: chain.join(","),
        task: "paper-deck",
        sensitive: true,
        timeoutMs: DECK_TIMEOUT_MS,
        maxSliceMs: Math.max(TLDR_SLICE_MAX_MS, DECK_TIMEOUT_MS),
        firstTokenMs: DECK_FIRST_TOKEN_MS,
        maxTokens: DECK_MAX_TOKENS,
      });
      let parsed: DeckParse;
      let json = true;
      let answer: unknown = null;
      try {
        answer = parseJson(result.content);
        if (shortening) {
          const short = (answer as { strings?: Record<string, unknown> })
            ?.strings;
          answer = structuredClone(shortening.answer);
          for (const path of shortening.paths) {
            const text = short?.[path];
            if (typeof text === "string") fields.patch(answer, path, text);
          }
        }
        parsed = parse(answer);
      } catch {
        json = false;
        parsed = { ok: false, reasons: ["not valid JSON"] };
      }
      attempts.push({
        ok: parsed.ok,
        reasons: parsed.ok ? [] : parsed.reasons,
        error: null,
        model: result.model,
        promptTokens: result.promptTokens ?? null,
        completionTokens: result.completionTokens ?? null,
        hitMaxTokens: (result.completionTokens ?? 0) >= DECK_MAX_TOKENS,
        ms: Date.now() - started,
        rejected: parsed.ok ? null : result.content,
      });
      if (parsed.ok) return { deck: parsed.deck, attempts };
      // The retry starts after the model that wrote the rejected deck, so a free model that answers but misses the checks cannot use up both attempts.
      chain = chain.slice(
        Math.min(chain.indexOf(result.model) + 1, chain.length - 1)
      );
      const over = json ? capOnlyFields(answer, parsed.reasons, fields) : null;
      shortening = over ? { answer, paths: over.map((o) => o.path) } : null;
      // Broken JSON has no fields to fix, and quoting it back got the same broken answer (17181, 2026-12-14), so it gets a fresh try.
      sent = over
        ? shortenMessages(messages[0], over)
        : json
          ? retryMessages(messages, result.content, parsed.reasons, retryNote)
          : messages;
    } catch (error) {
      attempts.push({
        ok: false,
        reasons: [],
        error: error instanceof Error ? error.message : String(error),
        model: null,
        promptTokens: null,
        completionTokens: null,
        hitMaxTokens: false,
        ms: Date.now() - started,
        rejected: null,
      });
    }
  }
  return { deck: null, attempts };
}

export function writeEnglishDeck(env: Env, input: DeckInput): Promise<DeckRun> {
  const { messages, evidence } = englishDeckPrompt(input);
  return attemptLoop(
    env,
    messages,
    (raw) => {
      const parsed = parseDeck(raw, "en", evidence);
      if (!parsed.ok) return parsed;
      const voice = deckVoiceIssues(parsed.deck);
      return voice.length ? { ok: false, reasons: voice } : parsed;
    },
    ENGLISH_RETRY,
    {
      strings: (raw) => deckStrings(raw),
      patch: (raw, path, text) => setPath(raw, path, text),
    }
  );
}

export async function writeVietnameseDeck(
  env: Env,
  input: DeckInput,
  en: Deck
): Promise<DeckRun> {
  const { evidence } = deckEvidence(input);
  const source = `${input.title}\n${input.abstract}`;
  const [system, rules] = await Promise.all([
    viSystemPrompt(env, VI_STYLE, source),
    loadActiveRules(env),
  ]);
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: vietnameseDeckPrompt(input, en) },
  ];
  return attemptLoop(
    env,
    messages,
    (answer) => {
      const { raw, missing } = translatedRawDeck(en, answer);
      if (missing.length)
        return {
          ok: false,
          reasons: [
            `strings missing or empty: ${missing.slice(0, 20).join(", ")}`,
          ],
        };
      const parsed = parseDeck(raw, "vi", evidence, en);
      if (!parsed.ok) return parsed;
      const issues = [
        ...vietnameseDraftIssues(en, parsed.deck, rules),
        ...deckVoiceIssues(parsed.deck),
      ];
      return issues.length ? { ok: false, reasons: issues } : parsed;
    },
    VIETNAMESE_RETRY,
    {
      strings: (answer) =>
        Object.fromEntries(
          Object.entries(
            (answer as { strings?: Record<string, unknown> })?.strings ?? {}
          ).filter((e): e is [string, string] => typeof e[1] === "string")
        ),
      patch: (answer, path, text) => {
        (answer as { strings: Record<string, string> }).strings[path] = text;
      },
    }
  );
}
