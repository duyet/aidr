#!/usr/bin/env node
// Vietnamese screen text for the visub cut (lang.mjs): the English script's kicker, headline, category, stat,
// statLabel, paper card, intro and outro titles and cover hook, written to screen.visub.json, which build.mjs lays
// over the English script. Voice, statWord, intro.focus, images and layout stay English: the English voice times them.
// A string the edition or the site already has in Vietnamese takes that copy (title → title_vi, text → text_vi,
// category → the Vietnamese mail's CATEGORY_VI in apps/web/worker/mail/render.ts). The rest goes to the visub.mjs
// model chain in the Worker's house style, with the story's title_vi/text_vi as the wording to follow. Each answer is
// checked (the visub.mjs line checks, the *marker* spans, the auto-script.mjs word limits, names the site's
// Vietnamese keeps); a model that fails is asked once more with the exact failures, then the next model goes; a
// quota or balance error skips the model at once. A field still only 1-2 words over its limit keeps the closest
// answer. A kicker or headline that still fails can use the story's title_vi whole when that line passes the same
// fact checks (a headline may be as long as the layout already shrinks); a kicker can fall back to the names and
// numbers that title keeps, then the Vietnamese category. The title is never cut, and English is never used as
// Vietnamese. Any other field no model gets right exits 1. Model text is never cut (a cut clause can drop a negation).
// The json is the cache: a field whose English is unchanged is never translated again (--force translates all).
// Usage: node scripts/visub-screen.mjs <date> [--force]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  complete,
  retry5xx,
  videoModels,
  WORD_LIMITS,
} from "./auto-script.mjs";
import { cutFor } from "./lang.mjs";
import { requireLlmKey } from "./local-llm-key.mjs";
import { envVar } from "./telegram-video.mjs";
import { houseStyle, lineProblems } from "./visub.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const MAIL = resolve(ROOT, "../../apps/web/worker/mail/render.ts");

const STORY_FIELDS = [
  "category",
  "kicker",
  "headline",
  "stat",
  "statLabel",
  "paper.title",
  "paper.abstract",
];
const SHOW_FIELDS = [
  "intro.title",
  "outro.title",
  "outro.follow",
  "thumb.hook",
];

const get = (o, path) => path.split(".").reduce((v, k) => v?.[k], o);
function put(o, path, value) {
  const keys = path.split(".");
  keys.slice(0, -1).reduce((v, k) => v[k], o)[keys.at(-1)] = value;
}

/** The screen text a viewer reads, as { key: English }: `s<rank>.<field>` per story, then the show's titles.
 *  A story without its own category shows the edition's. */
export function screenFields(script, edition) {
  const byRank = Object.fromEntries(edition.stories.map((s) => [s.rank, s]));
  const out = {};
  for (const s of script.stories)
    for (const f of STORY_FIELDS) {
      const en =
        f === "category" ? (s.category ?? byRank[s.rank]?.category) : get(s, f);
      if (typeof en === "string" && en.trim()) out[`s${s.rank}.${f}`] = en;
    }
  for (const f of SHOW_FIELDS) {
    const en = get(script, f);
    if (typeof en === "string" && en.trim()) out[f] = en;
  }
  return out;
}

/** The Vietnamese mail's category labels (CATEGORY_VI), read from source. */
export function categoryLabels(file = MAIL) {
  const body = readFileSync(file, "utf8").match(
    /^const CATEGORY_VI: Record<string, string> = \{([\s\S]*?)^\};/m
  )?.[1];
  if (!body) throw new Error(`cannot read CATEGORY_VI from ${file}`);
  return Object.fromEntries(
    [...body.matchAll(/^\s*(?:"([^"]+)"|(\w+)):\s*"([^"]+)",/gm)].map((m) => [
      m[1] ?? m[2],
      m[3],
    ])
  );
}

const storyOf = (key, edition) =>
  edition.stories.find((s) => `s${s.rank}` === key.split(".")[0]);

/** The Vietnamese the edition or the site already has for this English string, else null. */
export function storedVi(key, en, edition, categories) {
  if (key.endsWith(".category") && categories[en]) return categories[en];
  const ed = storyOf(key, edition);
  if (ed && en === ed.title && ed.title_vi) return ed.title_vi;
  if (ed && en === ed.text && ed.text_vi) return ed.text_vi;
  return null;
}

const NAME = /\p{Lu}[\p{L}\p{N}+-]*/gu;
const markers = (t) => [...t.matchAll(/\*([^*]*)\*/g)].map((m) => m[1].trim());

// "100K" may become "100.000" in Vietnamese press style.
const thousands = (t) =>
  t.replace(/(\d+(?:\.\d+)?)K\b/g, (_, n) => String(Number(n) * 1000));
// A label made of names ("Broadcom x Anthropic", "ChatGPT for Mac") may stay as it is.
const onlyNames = (t) => !t.split(/\s+/).some((w) => /^\p{Ll}{4,}/u.test(w));

/** Problems with one translated field (empty = fine). */
export function fieldProblems(key, en, vi, edition, wordLimit) {
  const asIs = typeof vi === "string" && /\d+K\b/.test(vi);
  const p = lineProblems(key, asIs ? en : thousands(en), vi).filter(
    (x) => !(x.endsWith(": not translated") && onlyNames(en))
  );
  if (typeof vi !== "string" || !vi.trim()) return p;
  const field = key.split(".").slice(1).join(".");
  const want = markers(en);
  const have = markers(vi);
  if (
    have.length !== want.length ||
    vi.split("*").length !== en.split("*").length
  )
    p.push(`${key}: ${want.length} *marker* span(s) expected`);
  else if (
    have.some((m) => !m) ||
    (have.length && vi.replace(/\*/g, "").trim() === have.join(" "))
  )
    p.push(`${key}: the marker must cover some words, not none or all`);
  const limit = wordLimit ?? WORD_LIMITS[field];
  const n = vi.replace(/\*/g, "").trim().split(/\s+/).length;
  if (limit && (n < limit[0] || n > limit[1]))
    p.push(`${key}: ${n} words, ${limit[0]}-${limit[1]} allowed`);
  // A name the site's Vietnamese for this story keeps as written must stay as written.
  const ed = storyOf(key, edition);
  if (ed) {
    const kept = new Set(
      `${ed.title_vi ?? ""} ${ed.text_vi ?? ""}`.match(NAME) ?? []
    );
    for (const name of new Set(en.match(NAME) ?? []))
      if (kept.has(name) && !vi.includes(name))
        p.push(`${key}: "${name}" is missing`);
  }
  return p;
}

/** Words a field may run past its limit when no model fits it: Vietnamese counts syllables, so the cap is tight. */
export const OVER_SLACK = 2;

/** A quota or balance answer (HTTP 402 or 429, upstream_exhausted, "Insufficient balance"): the model has nothing to give. */
export const isQuotaError = (e) =>
  /\b(402|429)\b|upstream_exhausted|insufficient balance/i.test(
    String(e?.message ?? e)
  );

/** A published title may run this long. motion.js shrinks .head to 2 lines on 9:16 and 4 on 16:9, down to 40px, which still holds a 25-word Vietnamese title. */
export const TITLE_HEADLINE_MAX = 28;

const flatCopy = (t) =>
  String(t ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const sameCopy = (a, b) => {
  const left = flatCopy(a);
  return left.length > 0 && left === flatCopy(b) && left.split(" ").length >= 3;
};

/** One marker span, not the whole line, so a published title can be a headline. */
function markedTitle(title) {
  const w = title.replace(/\*/g, "").trim().split(/\s+/).filter(Boolean);
  if (w.length < WORD_LIMITS.headline[0]) return null;
  return [w[0], `*${w[1]} ${w[2]}*`, ...w.slice(3)].join(" ");
}

/**
 * Vietnamese for a kicker or headline when no model answer passes. title_vi is used whole when it passes
 * the same fact checks. A kicker that does not fit uses the names and numbers that title keeps, then the
 * Vietnamese category. Never the English line.
 */
export function screenFallback(key, en, edition, categories = {}) {
  const field = key.split(".").slice(1).join(".");
  if (field !== "kicker" && field !== "headline") return null;
  const ed = storyOf(key, edition);
  const title = ed?.title_vi?.trim() ?? "";
  const usable = Boolean(title) && !sameCopy(title, ed?.title);
  if (field === "headline" && usable) {
    const vi = markedTitle(title);
    if (
      vi &&
      !fieldProblems(key, en, vi, edition, [
        WORD_LIMITS.headline[0],
        TITLE_HEADLINE_MAX,
      ]).length
    )
      return vi;
  }
  if (
    field === "kicker" &&
    usable &&
    !fieldProblems(key, en, title, edition).length
  )
    return title;
  if (field !== "kicker") return null;
  const hay = `${ed?.title_vi ?? ""} ${ed?.text_vi ?? ""}`;
  const kept = new Set(hay.match(NAME) ?? []);
  const names = [...new Set(en.match(NAME) ?? [])].filter((n) => kept.has(n));
  const nums = en.match(/\d+(?:[.,]\d+)*%?/g) ?? [];
  const line = [...names, ...nums].join(" ");
  const ok = (vi) => Boolean(vi) && !fieldProblems(key, en, vi, edition).length;
  if (ok(line)) return line;
  const cat = categories[ed?.category];
  if (!cat || cat === ed?.category) return null;
  const withCat = line ? `${cat} ${line}` : cat;
  return ok(withCat) ? withCat : null;
}

/** How many words `vi` is over its limit, when that is its only problem and within OVER_SLACK; else 0. */
export function overBy(key, vi, problems) {
  const limit = WORD_LIMITS[key.split(".").slice(1).join(".")];
  if (!limit || problems.length !== 1 || typeof vi !== "string") return 0;
  const over = vi.replace(/\*/g, "").trim().split(/\s+/).length - limit[1];
  return over > 0 && over <= OVER_SLACK && problems[0].includes(" words, ")
    ? over
    : 0;
}

/** What the next try is told about its last answer: each failed check, and to cut words when it ran long. */
const fixFor = (vi, problems) =>
  `${JSON.stringify(vi ?? null)} failed: ${problems.join("; ")}. Write a shorter rewrite within the limit and keep every required term.`;

const HOW = {
  category: "the story's topic label, one or two words",
  kicker: `who or what, ${WORD_LIMITS.kicker.join("-")} words (each Vietnamese syllable counts as a word)`,
  headline: `the news itself, ${WORD_LIMITS.headline.join("-")} words (each Vietnamese syllable counts as a word); put *stars* around the Vietnamese words that say what the starred English words say`,
  stat: "the giant number or state on screen, 1-4 words; in a giant stat write a magnitude in capitals, as in −20 TỶ USD",
  statLabel: "the small line under the stat, at most 10 words",
  "paper.title": "the title on a typographic card",
  "paper.abstract": "one or two sentences on a typographic card",
  "intro.title": "the opening screen's title",
  "outro.title": "the closing screen's title",
  "outro.follow": "the closing screen's follow line",
  "thumb.hook": "the cover still's hook, 3-7 words",
};

export function promptFor(items, edition, style = houseStyle()) {
  const fields = items.map(({ key, en, fix }) => {
    const ed = storyOf(key, edition);
    const field = ed ? key.split(".").slice(1).join(".") : key;
    const site = ed ? [ed.title_vi, ed.text_vi].filter(Boolean).join(". ") : "";
    return {
      key,
      en,
      what: HOW[field],
      ...(site ? { site_vi: site } : {}),
      ...(fix ? { fix } : {}),
    };
  });
  return [
    {
      role: "system",
      content: `${style.style}\n\n${style.overview}\n\nNow you write the on-screen text of the AI;DR Daily Brief, an English-language TV news video shown with Vietnamese subtitles. Viewers hear English and read Vietnamese, so every label, headline and title on screen is short Vietnamese that says what the English says. "site_vi" is how aidr.today already says the story in Vietnamese: use its wording and terms. Keep every number (Vietnamese press style: "20 triệu USD", "678.000", "44%"), and keep names, products, companies and labels such as H1, Q3 or GPT-5 as written. Keep "AI;DR" and "aidr.today" exactly. A field with "fix" failed these checks on an earlier answer: correct exactly that (it lists the field, the limit, the word count and any missing term). Answer with one JSON object only.`,
    },
    {
      role: "user",
      content: `Translate each field's "en" to Vietnamese. Return {"fields": {"<key>": "<Vietnamese>", ...}} with exactly these keys: ${items.map((i) => i.key).join(", ")}.\n\n${JSON.stringify(fields, null, 1)}`,
    },
  ];
}

/**
 * The Vietnamese screen text for an English script. Cached fields with the same English are kept, stored copy is
 * taken as is, and the rest goes to the models in turn: each call asks only for the fields still missing, a model
 * whose answer fails is asked once more with the failures, and a quota error skips it.
 * `llm(model, messages)` returns the raw model text (injected for tests). Returns { [key]: { en, vi, from } };
 * throws when a field has no valid answer.
 */
export async function translateScreen({
  script,
  edition,
  cached = {},
  categories = categoryLabels(),
  models,
  llm,
  style,
  log = console.log,
}) {
  const out = {};
  const todo = [];
  for (const [key, en] of Object.entries(screenFields(script, edition))) {
    const vi = storedVi(key, en, edition, categories);
    if (vi) out[key] = { en, vi, from: "edition" };
    else if (cached[key]?.en === en && cached[key].from !== "edition")
      out[key] = cached[key];
    else todo.push({ key, en });
  }
  const tried = [];
  const fix = {};
  const near = {};
  for (const model of todo.length ? models : []) {
    // One try, then one retry with the failures fed back; a quota or balance error skips the model at once.
    for (const _retry of [false, true]) {
      const pending = todo.filter((t) => !out[t.key]);
      if (!pending.length) break;
      let bad = [];
      let threw = false;
      try {
        const text = await llm(
          model,
          promptFor(
            pending.map((t) => ({ ...t, fix: fix[t.key] })),
            edition,
            style
          )
        );
        const answer =
          JSON.parse(
            text.replace(/^[\s\S]*?(\{)/, "$1").replace(/\}[^}]*$/, "}")
          ).fields ?? {};
        for (const { key, en } of pending) {
          const vi =
            typeof answer[key] === "string" ? answer[key].trim() : answer[key];
          const p = fieldProblems(key, en, vi, edition);
          if (p.length) {
            fix[key] = fixFor(vi, p);
            bad.push(
              ...p.map((x) => `${x} (got ${JSON.stringify(vi ?? null)})`)
            );
            const over = overBy(key, vi, p);
            if (over && over < (near[key]?.over ?? Infinity))
              near[key] = { vi, over, from: model };
          } else out[key] = { en, vi, from: model };
        }
      } catch (e) {
        threw = true;
        bad = [
          isQuotaError(e)
            ? `quota or balance error, skipped: ${e.message}`
            : e.message,
        ];
      }
      if (bad.length) {
        tried.push(`${model}: ${bad.slice(0, 4).join("; ")}`);
        log(`! ${tried.at(-1)}`);
      }
      // A model that threw (quota, network, bad JSON) is not asked again; one that answered wrongly is, once.
      if (threw) break;
    }
  }
  // A field still failing only by a word or two over its limit keeps the model's closest answer.
  for (const { key, en } of todo) {
    const n = near[key];
    if (out[key] || !n) continue;
    out[key] = { en, vi: n.vi, from: n.from };
    log(
      `! ${key}: kept "${n.vi}", ${n.over} word(s) over the limit (no model fit it)`
    );
  }
  // The published Vietnamese title, then the names it keeps. Not a cut, and not the English.
  for (const { key, en } of todo) {
    if (out[key]) continue;
    const vi = screenFallback(key, en, edition, categories);
    if (!vi) continue;
    out[key] = { en, vi, from: "edition" };
    log(`! ${key}: using the published Vietnamese, not a model answer`);
  }
  const missing = todo.filter((t) => !out[t.key]).map((t) => t.key);
  if (missing.length)
    throw new Error(
      `no valid Vietnamese screen text for ${missing.join(", ")}:\n  ${tried.join("\n  ") || "no model to translate with (ANYROUTER_API_KEY is not set)"}`
    );
  return out;
}

/**
 * The English script with its screen text in Vietnamese, for build.mjs. Throws when screen.visub.json does not
 * cover the script's current English. The English dateline goes too: the build writes the Vietnamese one.
 */
export function applyScreen(script, edition, fields) {
  const en = screenFields(script, edition);
  const stale = Object.keys(en).find((k) => fields?.[k]?.en !== en[k]);
  if (stale)
    throw new Error(
      `${cutFor("visub").subs.screen} does not match script.json (${stale}): rerun scripts/visub-screen.mjs`
    );
  const out = structuredClone(script);
  delete out.dateline;
  for (const key of Object.keys(en)) {
    const [head, ...rest] = key.split(".");
    const story = /^s\d+$/.test(head)
      ? out.stories.find((s) => `s${s.rank}` === head)
      : null;
    if (story) put(story, rest.join("."), fields[key].vi);
    else put(out, key, fields[key].vi);
  }
  return out;
}

async function main() {
  const argv = process.argv.slice(2);
  const date = argv[0];
  if (!date) throw new Error("usage: visub-screen.mjs <date> [--force]");
  const dir = join(ROOT, "editions", date);
  const file = join(dir, cutFor("visub").subs.screen);
  const read = (p) => JSON.parse(readFileSync(p, "utf8"));
  const script = read(join(dir, "script.json"));
  const edition = read(join(dir, "edition.json"));
  const cached =
    !argv.includes("--force") && existsSync(file) ? read(file).fields : {};
  const models = videoModels(envVar("ANYROUTER_VIDEO_MODEL"));
  const apiKey = requireLlmKey();
  const baseUrl =
    envVar("ANYROUTER_BASE_URL") ?? "https://anyrouter.dev/api/v1";
  const fields = await translateScreen({
    script,
    edition,
    cached,
    models,
    llm: (model, messages) =>
      retry5xx(() => complete({ model, messages, apiKey, baseUrl })),
  });
  const fresh = Object.entries(fields).filter(
    ([k, f]) => f.from !== "edition" && f !== cached[k]
  ).length;
  writeFileSync(file, `${JSON.stringify({ lang: "vi", fields }, null, 2)}\n`);
  console.log(
    `✓ editions/${date}/${cutFor("visub").subs.screen}: ${Object.keys(fields).length} fields (${fresh} translated now)`
  );
}

if (resolve(process.argv[1] ?? "") === import.meta.filename) await main();
