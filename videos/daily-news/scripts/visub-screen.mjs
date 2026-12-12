#!/usr/bin/env node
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

export function storedVi(key, en, edition, categories) {
  if (key.endsWith(".category") && categories[en]) return categories[en];
  const ed = storyOf(key, edition);
  if (ed && en === ed.title && ed.title_vi) return ed.title_vi;
  if (ed && en === ed.text && ed.text_vi) return ed.text_vi;
  return null;
}

const NAME = /\p{Lu}[\p{L}\p{N}+-]*/gu;
const markers = (t) => [...t.matchAll(/\*([^*]*)\*/g)].map((m) => m[1].trim());

const thousands = (t) =>
  t.replace(/(\d+(?:\.\d+)?)K\b/g, (_, n) => String(Number(n) * 1000));
const onlyNames = (t) => !t.split(/\s+/).some((w) => /^\p{Ll}{4,}/u.test(w));

export function fieldProblems(key, en, vi, edition) {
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
  const limit = WORD_LIMITS[field];
  const n = vi.replace(/\*/g, "").trim().split(/\s+/).length;
  if (limit && (n < limit[0] || n > limit[1]))
    p.push(`${key}: ${n} words, ${limit[0]}-${limit[1]} allowed`);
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

export const OVER_SLACK = 2;

export const isQuotaError = (e) =>
  /\b(402|429)\b|upstream_exhausted|insufficient balance/i.test(
    String(e?.message ?? e)
  );

export function overBy(key, vi, problems) {
  const limit = WORD_LIMITS[key.split(".").slice(1).join(".")];
  if (!limit || problems.length !== 1 || typeof vi !== "string") return 0;
  const over = vi.replace(/\*/g, "").trim().split(/\s+/).length - limit[1];
  return over > 0 && over <= OVER_SLACK && problems[0].includes(" words, ")
    ? over
    : 0;
}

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
      if (threw) break;
    }
  }
  for (const { key, en } of todo) {
    const n = near[key];
    if (out[key] || !n) continue;
    out[key] = { en, vi: n.vi, from: n.from };
    log(
      `! ${key}: kept "${n.vi}", ${n.over} word(s) over the limit (no model fit it)`
    );
  }
  const missing = todo.filter((t) => !out[t.key]).map((t) => t.key);
  if (missing.length)
    throw new Error(
      `no valid Vietnamese screen text for ${missing.join(", ")}:\n  ${tried.join("\n  ") || "no model to translate with (ANYROUTER_API_KEY is not set)"}`
    );
  return out;
}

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
