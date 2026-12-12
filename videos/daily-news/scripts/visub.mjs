#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { complete, retry5xx, videoModels } from "./auto-script.mjs";
import { lintText } from "./gate.mjs";
import { cutFor } from "./lang.mjs";
import { requireLlmKey } from "./local-llm-key.mjs";
import { envVar } from "./telegram-video.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const WORKER = resolve(ROOT, "../../apps/web/worker");

export function parseSrt(text) {
  return text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const at = lines.findIndex((l) => l.includes("-->"));
      if (at < 0)
        throw new Error(`SRT block without a time line: ${block.slice(0, 60)}`);
      const [start, end] = lines[at].split("-->").map((s) => s.trim());
      return {
        start,
        end,
        text: lines
          .slice(at + 1)
          .join(" ")
          .trim(),
      };
    });
}

export const formatSrt = (cues) =>
  cues
    .map((c, i) => `${i + 1}\n${c.start} --> ${c.end}\n${c.text}\n`)
    .join("\n");

export function sentences(cues) {
  const out = [];
  let cur = [];
  cues.forEach((c, i) => {
    cur.push(i);
    if (/[.!?]["'”’)]*$/.test(c.text) || i === cues.length - 1) {
      out.push({ cues: cur, en: cur.map((k) => cues[k].text).join(" ") });
      cur = [];
    }
  });
  return out;
}

export function splitAcross(vi, enTexts) {
  const words = vi.trim().split(/\s+/).filter(Boolean);
  const n = enTexts.length;
  if (n === 1) return [words.join(" ")];
  if (words.length < n) return enTexts.map(() => words.join(" "));
  const weights = enTexts.map((t) => Math.max(1, t.length));
  const total = weights.reduce((a, b) => a + b, 0);
  const out = [];
  let from = 0;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    acc += weights[k];
    let to =
      k === n - 1 ? words.length : Math.round((words.length * acc) / total);
    const lo = from + 1;
    const hi = words.length - (n - 1 - k);
    to = Math.min(Math.max(to, lo), hi);
    if (k < n - 1) {
      const marks = [0, -1, 1, -2, 2]
        .map((d) => to + d)
        .filter((c) => c >= lo && c <= hi && /[,.;:!?]$/.test(words[c - 1]));
      if (marks.length) to = marks[0];
    }
    out.push(words.slice(from, to).join(" "));
    from = to;
  }
  return out;
}

export function spreadWords(text, start, end) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const weights = words.map((w) => w.length + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = start;
  return words.map((w, k) => {
    const s = t;
    t += ((end - start) * weights[k]) / total;
    return { text: w, s, e: t };
  });
}

export function subsMismatch(cached, enCues) {
  if (!Array.isArray(cached)) return "no cues";
  if (cached.length !== enCues.length)
    return `${cached.length} cached cues, ${enCues.length} in the English captions`;
  const i = enCues.findIndex(
    (c, k) =>
      cached[k].start !== c.start ||
      cached[k].end !== c.end ||
      cached[k].en !== c.text
  );
  return i < 0 ? null : `cue ${i + 1} differs`;
}

export function retime(cached, enCues) {
  if (
    !Array.isArray(cached) ||
    cached.length !== enCues.length ||
    cached.some((c, k) => c.en !== enCues[k].text)
  )
    return null;
  return cached.map((c, k) => ({
    ...c,
    start: enCues[k].start,
    end: enCues[k].end,
  }));
}

export function houseStyle(workerDir = WORKER) {
  const viStyle = readFileSync(join(workerDir, "llm/vi-style.ts"), "utf8");
  const translate = readFileSync(join(workerDir, "llm/translate.ts"), "utf8");
  const terms = readFileSync(join(workerDir, "translation-terms.ts"), "utf8");
  const style = viStyle.match(/^export const VI_STYLE = `([\s\S]*?)`;$/m)?.[1];
  const overview = translate.match(
    /^export const RULES_OVERVIEW = `([\s\S]*?)`;$/m
  )?.[1];
  const prose = terms.match(
    /^export const KEEP_ENGLISH_PROSE =\s*"([^"]+)";/m
  )?.[1];
  if (!style || !overview || !prose)
    throw new Error(
      "cannot read VI_STYLE / RULES_OVERVIEW / KEEP_ENGLISH_PROSE from apps/web/worker"
    );
  const filled = style.replace(/\$\{KEEP_ENGLISH_PROSE\}/g, prose);
  if (filled.includes("${"))
    throw new Error("VI_STYLE has an interpolation visub.mjs does not know");
  return { style: filled, overview };
}

const TITLE_MAX = 100;
const chars = (t) => [...t.normalize("NFC")].length;

export function promptFor(lines, title, style = houseStyle()) {
  return [
    {
      role: "system",
      content: `${style.style}\n\n${style.overview}\n\nNow you write Vietnamese subtitles for the AI;DR Daily Brief, an English-language TV news video. Viewers hear the English anchors and read your line at the same time, so each line is short spoken Vietnamese that says what the English line says, in the same order. Keep every number in digits (Vietnamese press style for magnitudes: "60 tỷ USD", "678.000", "44%"), and keep names, products, companies and labels such as H1, Q3 or GPT-5 as written. Keep "AI;DR" and "aidr.today" exactly. Answer with one JSON object only.`,
    },
    {
      role: "user",
      content: `Translate each line. Return {"title": "<the title in Vietnamese, at most ${TITLE_MAX} characters>", "lines": [<exactly ${lines.length} strings, line i translates line i>]}.\n\n${JSON.stringify({ title: title ?? "", lines }, null, 1)}`,
    },
  ];
}

const digits = (t) =>
  (String(t ?? "").match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) =>
    n.replace(/[.,]/g, "")
  );
const flat = (t) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function lineProblems(label, en, vi) {
  if (typeof vi !== "string" || !vi.trim()) return [`${label}: empty`];
  const p = [];
  const have = new Set(digits(vi));
  for (const n of digits(en))
    if (!have.has(n)) p.push(`${label}: number ${n} is missing`);
  for (const keep of ["AI;DR", "aidr.today"])
    if (en.includes(keep) && !vi.includes(keep))
      p.push(`${label}: "${keep}" is missing`);
  if (en.split(/\s+/).length >= 3 && flat(en) === flat(vi))
    p.push(`${label}: not translated`);
  p.push(...lintText(label, vi));
  return p;
}

const parseAnswer = (text) =>
  JSON.parse(text.replace(/^[\s\S]*?(\{)/, "$1").replace(/\}[^}]*$/, "}"));

export function checkAnswer(text, lines, title, check = lineProblems) {
  const json = parseAnswer(text);
  const out = Array.isArray(json.lines)
    ? json.lines.map((l) => (typeof l === "string" ? l.trim() : l))
    : [];
  if (out.length !== lines.length)
    return { problems: [`${out.length} lines for ${lines.length}`] };
  const problems = lines.flatMap((en, i) => check(`line ${i + 1}`, en, out[i]));
  const viTitle = typeof json.title === "string" ? json.title.trim() : "";
  if (title) problems.push(...lineProblems("title", title, viTitle));
  return { title: title ? viTitle : null, lines: out, problems };
}

function viDate(date) {
  const d = new Date(`${date}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date ?? "") &&
    !Number.isNaN(d.getTime()) &&
    d.toISOString().startsWith(date)
    ? `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`
    : "";
}

function titlePromptFor(en, vi, style = houseStyle()) {
  return [
    {
      role: "system",
      content: `${style.style}\n\nNow you shorten the Vietnamese YouTube title of the AI;DR Daily Brief, an English-language news video. Keep its numbers, names and date. Answer with one JSON object only.`,
    },
    {
      role: "user",
      content: `This Vietnamese title is ${chars(vi)} characters; YouTube allows at most ${TITLE_MAX}. Rewrite it in at most ${TITLE_MAX} characters. Return {"title": "<the shorter Vietnamese title>"}.\n\n${JSON.stringify({ english: en, vietnamese: vi }, null, 1)}`,
    },
  ];
}

async function fitTitle({ en, vi, date, model, llm, style, log }) {
  if (chars(vi) <= TITLE_MAX) return vi.normalize("NFC");
  log(
    `! ${model}: title is ${chars(vi)} characters, over ${TITLE_MAX}; asking for a shorter one`
  );
  try {
    const t = String(
      parseAnswer(await llm(model, titlePromptFor(en, vi, style))).title ?? ""
    ).trim();
    const problems = lineProblems("title", en, t);
    if (chars(t) > TITLE_MAX)
      problems.push(`title: ${chars(t)} characters, over ${TITLE_MAX}`);
    if (!problems.length) return t.normalize("NFC");
    log(`! ${model}: ${problems.join("; ")}`);
  } catch (e) {
    log(`! ${model}: ${e.message}`);
  }
  const day = viDate(date);
  const fixed = day ? `Bản tin AI;DR | ${day}` : "Bản tin AI;DR";
  log(
    `! posting "${fixed}" for the title over ${TITLE_MAX} characters: ${vi.normalize("NFC")}`
  );
  return fixed;
}

async function firstValid({ what, models, llm, messages, check, log }) {
  if (!models.length) throw new Error("no model to translate with");
  const tried = [];
  for (const model of models) {
    try {
      const a = check(await llm(model, messages));
      if (!a.problems.length) return { model, ...a };
      tried.push(`${model}: ${a.problems.slice(0, 4).join("; ")}`);
    } catch (e) {
      tried.push(`${model}: ${e.message}`);
    }
    log(`! ${tried.at(-1)}`);
  }
  throw new Error(`no valid Vietnamese ${what}:\n  ${tried.join("\n  ")}`);
}

export async function translateCues({
  cues,
  title,
  date,
  models,
  llm,
  style,
  log = console.log,
}) {
  const groups = sentences(cues);
  const lines = groups.map((g) => g.en);
  const a = await firstValid({
    what: "subtitles",
    models,
    llm,
    messages: promptFor(lines, title, style),
    check: (text) => checkAnswer(text, lines, title),
    log,
  });
  const vi = new Array(cues.length);
  groups.forEach((g, i) => {
    splitAcross(
      a.lines[i],
      g.cues.map((k) => cues[k].text)
    ).forEach((t, j) => {
      vi[g.cues[j]] = t;
    });
  });
  return {
    model: a.model,
    title:
      a.title &&
      (await fitTitle({
        en: title,
        vi: a.title,
        date,
        model: a.model,
        llm,
        style,
        log,
      })),
    cues: cues.map((c, i) => ({
      start: c.start,
      end: c.end,
      en: c.text,
      vi: vi[i],
    })),
  };
}

export function enPost(postsMd) {
  const yt = postsMd
    .match(/<!-- posts:en -->([\s\S]*?)<!-- \/posts:en -->/)?.[1]
    ?.match(/## YouTube \(16:9\)\n([\s\S]*?)(?=\n## |$)/)?.[1];
  const field = (name) =>
    yt
      ?.match(
        new RegExp(
          `\\*\\*${name}\\*\\*[^\\n]*\\n\\n([\\s\\S]*?)(?=\\n\\n\\*\\*|$)`
        )
      )?.[1]
      ?.trim();
  const out = {
    title: field("Title"),
    desc: field("Description"),
    tags: yt?.match(/\*\*Tags:\*\*\s*(.*)/)?.[1]?.trim(),
  };
  if (!out.title || !out.desc || !out.tags)
    throw new Error(
      "posts.md has no English YouTube (16:9) title, description and tags: build the English cut first"
    );
  return out;
}

export function splitLine(line) {
  const m = line.match(/^(\d+:\d{2}\s+|\d+\.\s+)?(.*?)(\s*https?:\/\/\S+)?$/);
  return { head: m[1] ?? "", text: m[2], tail: m[3] ?? "" };
}

const HASHTAGS = /^#\S+(\s+#\S+)*$/;

export function postLineProblems(label, en, vi) {
  if (!HASHTAGS.test(en)) {
    const lost = (en.match(/https?:\/\/\S+/g) ?? []).filter(
      (u) => typeof vi === "string" && !vi.includes(u)
    );
    return [
      ...lineProblems(label, en, vi),
      ...lost.map((u) => `${label}: link ${u} is missing`),
    ];
  }
  const tags = typeof vi === "string" ? vi.trim().split(/\s+/) : [];
  if (tags.length !== en.split(/\s+/).length)
    return [`${label}: ${tags.length} hashtags for ${en.split(/\s+/).length}`];
  const bad = tags.filter((t) => !/^#[A-Za-z0-9_]+$/.test(t));
  return bad.length ? [`${label}: not a plain hashtag: ${bad.join(" ")}`] : [];
}

export function postPromptFor(lines, style = houseStyle()) {
  return [
    {
      role: "system",
      content: `${style.style}\n\n${style.overview}\n\nNow you translate the YouTube description of the AI;DR Daily Brief, an English-language news video, for Vietnamese viewers. Translate each line on its own, in order: a summary line, story headlines, chapter titles and short labels. Keep every number in digits (Vietnamese press style for magnitudes: "60 tỷ USD", "678.000", "44%"), and keep names, products, companies and labels such as H1, Q3 or GPT-5 as written. Keep "AI;DR" and "aidr.today" exactly. A line of hashtags stays that many hashtags, each without spaces, accents or marks, names kept (#Meta stays #Meta). Answer with one JSON object only.`,
    },
    {
      role: "user",
      content: `Translate each line. Return {"lines": [<exactly ${lines.length} strings, line i translates line i>]}.\n\n${JSON.stringify({ lines }, null, 1)}`,
    },
  ];
}

const VI_TAGS = ["tin AI hôm nay", "trí tuệ nhân tạo"];

export const viLinks = (text) =>
  text.replace(
    /https:\/\/aidr\.today(\/date\/\d{4}-\d{2}-\d{2})?\/?(?=\s|$)/gm,
    (_, day) => `https://aidr.today${day ?? "/"}?lang=vi`
  );

export async function translatePost({
  en,
  title,
  cached = {},
  chain,
  style,
  log = console.log,
}) {
  const parts = en.desc.split("\n").map(splitLine);
  const texts = [
    ...new Set([
      ...(title ? [] : [en.title]),
      ...parts.map((p) => p.text).filter((t) => t.trim()),
    ]),
  ];
  const lines = {};
  for (const t of texts) if (Object.hasOwn(cached, t)) lines[t] = cached[t];
  const todo = texts.filter((t) => !Object.hasOwn(lines, t));
  let model = null;
  if (todo.length) {
    const { models, llm } = chain();
    const a = await firstValid({
      what: "YouTube description",
      models,
      llm,
      messages: postPromptFor(todo, style),
      check: (text) =>
        checkAnswer(text, todo, null, (label, enLine, vi) => [
          ...postLineProblems(label, enLine, vi),
          ...(enLine === en.title && [...String(vi)].length > TITLE_MAX
            ? [`${label}: a title over ${TITLE_MAX} characters`]
            : []),
        ]),
      log,
    });
    todo.forEach((t, i) => {
      lines[t] = a.lines[i];
    });
    model = a.model;
  }
  const viTitle = title ?? lines[en.title];
  if ([...viTitle].length > TITLE_MAX)
    throw new Error(
      `the Vietnamese title is over ${TITLE_MAX} characters: ${viTitle}`
    );
  const desc = viLinks(
    parts
      .map((p) => p.head + (p.text.trim() ? lines[p.text] : p.text) + p.tail)
      .join("\n")
  );
  const tags = [
    ...new Set(
      [...en.tags.split(","), ...VI_TAGS].map((t) => t.trim()).filter(Boolean)
    ),
  ].join(", ");
  return { model, lines, title: viTitle, desc, tags };
}

export async function buildSubs({ date, force = false, chain, root = ROOT }) {
  const cut = cutFor("visub");
  const dir = join(root, "editions", date);
  const srt = join(dir, cutFor("en").captions);
  if (!existsSync(srt))
    throw new Error(`${srt} is missing: build the English cut first`);
  const cues = parseSrt(readFileSync(srt, "utf8"));
  const jsonPath = join(dir, cut.subs.json);
  const cached = existsSync(jsonPath)
    ? JSON.parse(readFileSync(jsonPath, "utf8"))
    : null;
  let subs = cached;
  const moved =
    !force && cached && subsMismatch(cached.cues, cues)
      ? retime(cached.cues, cues)
      : null;
  if (moved) {
    subs = { ...cached, cues: moved };
    writeFileSync(jsonPath, `${JSON.stringify(subs, null, 2)}\n`);
    console.log(
      `= editions/${date}/${cut.subs.json}: same English cues at new times; retimed, not translated again`
    );
  } else if (force || !cached || subsMismatch(cached.cues, cues)) {
    if (cached && !force)
      console.log(
        `  ${cut.subs.json}: ${subsMismatch(cached.cues, cues)}; translating again`
      );
    const { models, llm } = chain();
    const script = JSON.parse(readFileSync(join(dir, "script.json"), "utf8"));
    const out = await translateCues({
      cues,
      title: script.post?.youtubeTitle ?? null,
      date,
      models,
      llm,
    });
    subs = {
      lang: "vi",
      model: out.model,
      at: new Date().toISOString(),
      title: out.title,
      cues: out.cues,
    };
    writeFileSync(jsonPath, `${JSON.stringify(subs, null, 2)}\n`);
    console.log(
      `✓ editions/${date}/${cut.subs.json}: ${cues.length} cues from ${out.model}`
    );
  } else
    console.log(
      `= editions/${date}/${cut.subs.json}: cached (${subs.model}); --force to translate again`
    );
  writeFileSync(
    join(dir, cut.subs.srt),
    formatSrt(
      subs.cues.map((c) => ({ start: c.start, end: c.end, text: c.vi }))
    )
  );
  console.log(`✓ editions/${date}/${cut.subs.srt}`);
}

async function main() {
  const argv = process.argv.slice(2);
  const date = argv[0];
  if (!date) throw new Error("usage: visub.mjs <date> [--youtube] [--force]");
  const cut = cutFor("visub");
  const dir = join(ROOT, "editions", date);
  const force = argv.includes("--force");
  const chain = () => {
    const apiKey = requireLlmKey();
    const models = videoModels(envVar("ANYROUTER_VIDEO_MODEL"));
    const baseUrl =
      envVar("ANYROUTER_BASE_URL") ?? "https://anyrouter.dev/api/v1";
    return {
      models,
      llm: (model, messages) =>
        retry5xx(() => complete({ model, messages, apiKey, baseUrl })),
    };
  };
  if (argv.includes("--youtube")) {
    const subsPath = join(dir, cut.subs.json);
    const ytPath = join(dir, cut.subs.youtube);
    const prev =
      existsSync(ytPath) && !force
        ? JSON.parse(readFileSync(ytPath, "utf8"))
        : null;
    const out = await translatePost({
      en: enPost(readFileSync(join(dir, "posts.md"), "utf8")),
      title: existsSync(subsPath)
        ? (JSON.parse(readFileSync(subsPath, "utf8")).title ?? null)
        : null,
      cached: prev?.lines ?? {},
      chain,
    });
    const meta = {
      lang: "vi",
      model: out.model ?? prev?.model,
      at: out.model ? new Date().toISOString() : prev?.at,
      title: out.title,
      desc: out.desc,
      tags: out.tags,
      lines: out.lines,
    };
    writeFileSync(ytPath, `${JSON.stringify(meta, null, 2)}\n`);
    console.log(
      `${out.model ? "✓" : "="} editions/${date}/${cut.subs.youtube}: ${out.model ? `translated with ${out.model}` : "every line cached"}`
    );
    return;
  }
  await buildSubs({ date, force, chain });
}

if (resolve(process.argv[1] ?? "") === import.meta.filename) await main();
