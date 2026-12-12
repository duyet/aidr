import { existsSync } from "node:fs";
import { join } from "node:path";
import { cutFor, formatsOf } from "./lang.mjs";

export const cutName = (date, lang, fmt) => `${date}-${lang}-${fmt}`;

export function addRows(rows, { date, langs, config, dir }) {
  for (const lang of langs) {
    const c = cutFor(lang);
    for (const fmt of formatsOf(c, config)) {
      const cut = cutName(date, lang, fmt);
      if (rows.some((r) => r.cut === cut)) continue;
      rows.push({
        cut,
        lang,
        fmt,
        path: join(dir, "renders", c.video(date, fmt)),
        cover: join(dir, "renders", c.cover(date, fmt)),
        state: "queued",
      });
    }
  }
  return rows;
}

export function needsRender(r, { renderPublished = false, exists }) {
  if (!renderPublished && r.youtube?.id) return false;
  return !exists(r.path) || !exists(r.cover);
}

export function telegramTodo(rows, langs, fmt) {
  const viPosted = rows.some((r) => r.lang === "vi" && r.telegram);
  return rows.filter(
    (r) =>
      langs.includes(r.lang) &&
      r.fmt === fmt &&
      !r.telegram &&
      !(r.lang === "visub" && viPosted)
  );
}

export function viPageCut(pages, rows) {
  const vi = pages.vi ?? {};
  const en = pages.en ?? {};
  const ids = [vi["16x9"], vi["9x16"]].filter(Boolean);
  if (!ids.length || ids.some((id) => id === en["16x9"] || id === en["9x16"]))
    return null;
  const known = rows.find(
    (r) => r.lang !== "en" && ids.includes(r.youtube?.id)
  );
  if (known) return known.lang;
  return vi["9x16"] ? "vi" : "visub";
}

export function seedIds(lang, pages, rows) {
  if (cutFor(lang).page === "en") return pages.en ?? {};
  return viPageCut(pages, rows) === lang ? (pages.vi ?? {}) : {};
}

export const voiceFirst = (rows, langs, viPage) =>
  viPage === "vi" ||
  langs.includes("vi") ||
  rows.some((r) => r.lang === "vi" && r.youtube?.id);

export function uploadTodo(rows, langs, viPage = null) {
  const skipSubs = voiceFirst(rows, langs, viPage);
  return rows.filter(
    (r) =>
      langs.includes(r.lang) &&
      !r.youtube?.id &&
      !(r.lang === "visub" && skipSubs)
  );
}

export function attachTodo(rows, langs, { viPage = null, dry = false } = {}) {
  const skipSubs = voiceFirst(rows, langs, viPage);
  return langs.filter(
    (l) =>
      !(l === "visub" && skipSubs) &&
      rows.some((r) => r.lang === l && (dry || r.youtube?.id) && !r.attached)
  );
}

export function dayVideoArgs({ date, lang, rows, title }) {
  const cuts = rows.filter((r) => r.lang === lang);
  const id = (fmt) =>
    cuts.find((r) => r.fmt === fmt)?.youtube?.id ?? `<${fmt} id>`;
  const args = ["day-video", date, "--lang", cutFor(lang).page];
  if (cuts.some((r) => r.fmt === "16x9")) args.push("--video", id("16x9"));
  if (cuts.some((r) => r.fmt === "9x16")) args.push("--short", id("9x16"));
  if (title) args.push("--title", title);
  return args;
}

export function dayVideoPostedArgs(date, r) {
  return [
    "day-video-posted",
    date,
    "--channel",
    `telegram-${cutFor(r.lang).page}`,
    "--ref",
    `${r.telegram.chat_id}/${r.telegram.message_id}`,
  ];
}

export function uploadArgs(r, dir, exists = existsSync) {
  const c = cutFor(r.lang);
  const kind = r.fmt === "9x16" ? "short" : "long";
  const meta = join(dir, c.subs?.youtube ?? "posts.md");
  const args = [
    r.path,
    "--meta",
    meta,
    "--lang",
    c.page,
    "--audio-lang",
    c.audio,
    "--kind",
    kind,
  ];
  if (kind === "long" && hasCover(r, exists)) args.push("--cover", r.cover);
  return args;
}

const RETRY_DELAYS_MS = [2000, 6000];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function dayPageIds(date, l, fetchPage = fetch, sleep = pause) {
  const url = `https://aidr.today/date/${date}.md?lang=${l}`;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetchPage(url);
    } catch (err) {
      if (attempt >= RETRY_DELAYS_MS.length) throw err;
      await sleep(RETRY_DELAYS_MS[attempt]);
      continue;
    }
    if (res.status === 404) return {};
    if (res.ok) {
      const md = await res.text();
      return {
        "16x9": md.match(/^- YouTube: \S+watch\?v=([\w-]{11})/m)?.[1],
        "9x16": md.match(/^- YouTube Shorts: \S+\/shorts\/([\w-]{11})/m)?.[1],
      };
    }
    const transient = res.status >= 500 || res.status === 429;
    if (!transient || attempt >= RETRY_DELAYS_MS.length)
      throw new Error(
        `day page ${date} (${l}): HTTP ${res.status}; cannot tell what is already published, so not uploading`
      );
    await sleep(RETRY_DELAYS_MS[attempt]);
  }
}

export function parseUpload(out) {
  const line = (k) =>
    out.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1]?.trim() || undefined;
  return {
    id: line("ID"),
    url: line("URL"),
    oembed: line("OEMBED"),
    done: [...out.matchAll(/^DONE=(\w+)$/gm)].map((m) => m[1]),
    fail: out.match(/^FAIL: (.*)$/m)?.[1],
  };
}

export const hasCover = (r, exists = existsSync) =>
  Boolean(r.cover) && exists(r.cover);

export const finishSteps = (r, privacy, exists = existsSync) => [
  ...(r.fmt === "16x9" && hasCover(r, exists) ? ["thumb"] : []),
  "playlist",
  ...(privacy === "public" ? ["oembed"] : []),
];

export const pendingSteps = (needed, up) =>
  needed.filter((s) => !up.done.includes(s));

export const finishTodo = (rows, langs) =>
  rows.filter((r) => langs.includes(r.lang) && r.youtube?.pending?.length);
