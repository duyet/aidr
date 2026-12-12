#!/usr/bin/env node
// Build the later cuts of the iPhone launch film: three more films, each in English and Vietnamese, 16:9 and 9:16.
//   tour  the app's features one after another, each on a real capture (27 s; Vietnamese 27.5 s)
//   news  the day's headlines through the app, from 70 stories to the top 8 (17 s; 18.5 s)
//   hook  a short fast cut for TikTok, Reels and Shorts (12.4 s; 13.2 s)
// Writes cuts/<cut>-<lang>-<16x9|9x16>/index.html and cover/index.html, links each folder's assets/ to the
// project's, and makes the voice parts and music beds in assets/bgm/ (ignored).
//   node scripts/cuts.mjs [tour|news|hook]
// Inputs: data/cuts/<cut>.<lang>.json, assets/voice/<cut>/<lang>/ (scripts/takes.mjs), assets/live/ (scripts/live.py),
// assets/music/<cut>.mp3 and assets/sfx/ (scripts/sound.mjs). Needs ffmpeg and ffprobe on PATH.
// The phone, the type and the end card are the first film's (scripts/build.mjs), copied here so that file and its
// four approved cuts stay as they are.
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const probe = (p) =>
  Number(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      join(ROOT, p),
    ]).toString()
  );
const logoSvg = read("assets/logo.svg").replace(/<!--[\s\S]*?-->\s*/, "");
const FONTS = read("scripts/fonts.css");
const FPS = 30;
const round = (t) => Math.round(t * FPS) / FPS;
// The captures are 1206x2622; the screen keeps that shape.
const PH = { w: 720, h: 1518, bezel: 20, depth: 72, layers: 24 };
const SW = PH.w - 2 * PH.bezel,
  SH = PH.h - 2 * PH.bezel;
const live = (name) => `assets/live/${name}.webp`;
// The status bar and the tab bar, as fractions of the screen's height.
const WIN = { top: 0.062, bottom: 0.115 };

// Scene starts (S), where each voice part starts (AT) and each bed's first beat. tour and news are 120 BPM
// (beat 0.5 s), hook is 150 BPM (beat 0.4 s); every cut sits on a beat (scripts/beats.mjs measured the tracks).
const CUTS = {
  // TOTAL: each language ends about a second after its last spoken word.
  // BED: the bed's level between voice lines and how far it drops under one (default 0.5 and 0.37). tour and news
  // keep it near the voice's own level in the gaps, so the music does not jump each time the voice stops.
  tour: {
    TOTAL: { en: 27, vi: 27.5 },
    musicIn: 0.04,
    theme: "sun",
    BED: [0.3, 0.17],
    S: {
      feed: 0,
      today: 3,
      share: 8,
      archive: 11.5,
      notify: 15.5,
      offline: 17.5,
      lang: 19,
      signin: 20.5,
      end: 22,
    },
    AT: { l1: 0.15, l2a: 3.12, l2b: 4.7, l3: 8.15, l4: 11.65, l5: 22.4 },
  },
  news: {
    TOTAL: { en: 17, vi: 18.5 },
    musicIn: 0.03,
    theme: "ink",
    BED: [0.3, 0.17],
    S: { flood: 0, eight: 2.5, rank: 5.5, caught: 9, end: 12 },
    AT: { l1: 0.12, l2: 2.65, l3: 5.65, l4: 9.15, l5: 12.4 },
  },
  // LIMIT: a voice part that has to end before a cut.
  // ALIGN: the line's second caption group ("in two minutes.") is spoken on this time, the cut it is set on.
  // DROP: the bed falls away for a quarter of a second here, so the stop is heard.
  hook: {
    TOTAL: { en: 12.4, vi: 13.2 },
    musicIn: 0.05,
    theme: "paper",
    DROP: 2.4,
    S: { scroll: 0, stop: 2.4, ranked: 5.2, summed: 6.4, done: 7.6, end: 8.8 },
    AT: { l1: 0.05, l2a: 2.42, l2b: 3.0, l3a: 5.3, l3b: 7.64, l4: 8.95 },
    LIMIT: { l2b: 5.2, l3a: 7.62 },
    ALIGN: { l3: 6.4 },
  },
};

/** Voice parts, word times and the type blocks of one cut in one language. */
function plan(cut, lang) {
  const C = CUTS[cut];
  C.total = C.TOTAL[lang];
  const script = json(`data/cuts/${cut}.${lang}.json`);
  const dir = `assets/voice/${cut}/${lang}`;
  mkdirSync(join(ROOT, "assets/bgm"), { recursive: true });
  const clips = [];
  const starts = {};
  // Seconds of silence at the head of a file. A voice part is placed so its first sound, not its first sample,
  // falls on AT, and its words are timed from that sound: the engine's own word times can lead the audio.
  const lead = (file) => {
    const log = spawnSync("ffmpeg", [
      "-hide_banner",
      "-i",
      join(ROOT, file),
      "-af",
      "silencedetect=noise=-40dB:d=0.02",
      "-f",
      "null",
      "-",
    ]).stderr.toString();
    const m = /silence_start: (-?[\d.]+)[\s\S]*?silence_end: ([\d.]+)/.exec(
      log
    );
    return m && Number(m[1]) <= 0.01 ? Number(m[2]) : 0;
  };
  const add = (id, src, words, at, len) => {
    const silent = lead(src);
    const start = Math.max(0, round(at - silent));
    clips.push({ id, src, at: start, len });
    return words.map((w) => round(start + silent + w.start - words[0].start));
  };
  for (const l of script.lines) {
    const words = json(`${dir}/${l.id}.words.json`);
    const len = probe(`${dir}/${l.id}.wav`);
    if (!l.split) {
      starts[l.id] = add(l.id, `${dir}/${l.id}.wav`, words, C.AT[l.id], len);
      continue;
    }
    // A line of two sentences is cut at the middle of its pause, so each half starts on its own shot.
    const cutAt = (words[l.split - 1].end + words[l.split].start) / 2;
    const part = (name, args) => {
      const out = `assets/bgm/${cut}-${l.id}${name}-${lang}.wav`;
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-y",
        "-i",
        join(ROOT, dir, `${l.id}.wav`),
        ...args,
        join(ROOT, out),
      ]);
      return out;
    };
    const aEnd = Math.min(cutAt, words[l.split - 1].end + 0.1);
    // ALIGN moves the first half so the word that opens the line's second caption group is spoken on a cut.
    const aAt =
      C.ALIGN?.[l.id] && l.groups
        ? C.ALIGN[l.id] - (words[l.groups[0]].start - words[0].start)
        : C.AT[`${l.id}a`];
    const a = add(
      `${l.id}a`,
      part("a", [
        "-t",
        aEnd.toFixed(3),
        "-af",
        `afade=t=out:st=${(aEnd - 0.03).toFixed(3)}:d=0.03`,
      ]),
      words.slice(0, l.split),
      aAt,
      aEnd
    );
    // The second half waits for the first when a language reads the first one longer.
    const b = add(
      `${l.id}b`,
      part("b", ["-ss", cutAt.toFixed(3)]),
      words.slice(l.split),
      Math.max(
        C.AT[`${l.id}b`],
        a.at(-1) + (words[l.split - 1].end - words[l.split - 1].start) + 0.12
      ),
      len - cutAt
    );
    starts[l.id] = [...a, ...b];
  }
  const line = (id) => script.lines.find((l) => l.id === id);
  /** Rows of words for a spoken line (or one half of it): every caption word, timed to its spoken word. */
  const spoken = (id, cols, part) => {
    const l = line(id);
    const caption = l.text.split(/\s+/);
    if (caption.length !== starts[id].length && !l.say)
      throw new Error(
        `${cut} ${lang} ${id}: caption and voice word counts differ`
      );
    let words = caption.map((text, i) => ({
      i,
      text,
      at: starts[id][i],
      mark: l.mark?.includes(i) ?? false,
      em: l.em?.includes(i) ?? false,
      keep: l.keep?.includes(i) ?? false,
    }));
    // part: 0 or 1 for the halves of a split line, or [from, to) word indices.
    if (Array.isArray(part)) words = words.slice(part[0], part[1]);
    else if (part !== undefined)
      words = part === 0 ? words.slice(0, l.split) : words.slice(l.split);
    return wrap(words, cols);
  };
  /** Rows for a caption nobody speaks: whole on the cut, so a short shot leaves time to read it. late: [first word, time] for words that wait for an event in the shot. */
  const silent = (key, cols, from, late) =>
    wrap(
      script.captions[key].split(/\s+/).map((text, i) => ({
        i,
        text,
        at: late && i >= late[0] ? late[1] : from,
        mark: false,
        em: false,
      })),
      cols
    );
  const wordAt = (id, i) => starts[id][i];
  const said = (id, start) => {
    const i = json(`${dir}/${id}.words.json`).findIndex((w) =>
      w.text.toLowerCase().startsWith(start)
    );
    return i < 0 ? undefined : starts[id][i];
  };
  return { cut, lang, script, clips, spoken, silent, wordAt, said };
}

/** Rows of at most "cols" characters, in as few rows as fit and as even as they can be (no one-word last row). */
function wrap(words, cols) {
  const len = (a, b) =>
    words
      .slice(a, b)
      .map((w) => w.text)
      .join(" ").length;
  const n = words.length;
  for (let k = Math.max(1, Math.ceil(len(0, n) / cols)); k <= n; k++) {
    let best = null;
    const walk = (start, left, rows) => {
      if (left === 1) {
        const all = [...rows, [start, n]];
        const sizes = all.map(([a, b]) => len(a, b));
        const score = [
          Math.max(...sizes),
          sizes.reduce((s, x) => s + x * x, 0),
        ];
        if (
          !best ||
          score[0] < best.score[0] ||
          (score[0] === best.score[0] && score[1] < best.score[1])
        )
          best = { rows: all, score };
        return;
      }
      // A word marked "keep" stays on the row of the word before it ("bảy mươi").
      for (let end = start + 1; end <= n - (left - 1); end++)
        if (!words[end].keep) walk(end, left - 1, [...rows, [start, end]]);
    };
    walk(0, k, []);
    if (best && (best.score[0] <= cols || k === n))
      return best.rows.map(([a, b]) => words.slice(a, b));
  }
  return [words];
}

/** Seconds from a file's start to its loudest 10 ms, so a sound's peak can sit on its visual hit. */
const peaks = {};
function peakOf(file) {
  if (peaks[file]) return peaks[file];
  const SR = 22050,
    HOP = 220;
  const pcm = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      join(ROOT, file),
      "-ac",
      "1",
      "-ar",
      String(SR),
      "-f",
      "s16le",
      "-",
    ],
    { maxBuffer: 1 << 26 }
  );
  const a = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1);
  let best = 0,
    at = 0;
  for (let i = 0; i < a.length; i += HOP) {
    let m = 0;
    for (let j = i; j < Math.min(i + HOP, a.length); j++)
      m = Math.max(m, Math.abs(a[j]));
    if (m > best) [best, at] = [m, i / SR];
  }
  if (best < 32768 * 10 ** (-12 / 20))
    throw new Error(
      `${file} peaks under -12 dBFS; regenerate or normalize it (scripts/sound.mjs)`
    );
  peaks[file] = { peak: at, duration: probe(file) };
  return peaks[file];
}

/** Two effects are cut from longer files, as in the first film: the sub drop trimmed to its attack and faded before
 * the voice comes in, and a 60 ms tap from the head of the tick. */
const DERIVED = {
  drop: [
    "assets/sfx/drop.mp3",
    "silenceremove=start_periods=1:start_threshold=-30dB,atrim=0:0.5,afade=t=out:st=0.15:d=0.35",
  ],
  tap: [
    "assets/sfx/tick.mp3",
    "silenceremove=start_periods=1:start_threshold=-35dB,atrim=0:0.06,afade=t=out:st=0.02:d=0.04,highpass=f=700,volume=6dB,alimiter=limit=0.9:level=false",
  ],
  // The rush is level from its first frame; faded in so it builds into the cut it ends on.
  rushin: [
    "assets/sfx/rush.mp3",
    "atrim=0:2.22,afade=t=in:st=0:d=2.2:curve=qua",
  ],
  // The shutter without the 0.3 s of room noise before its click.
  click: ["assets/sfx/shutter.mp3", "atrim=start=0.31,asetpts=PTS-STARTPTS"],
};
function buildDerived() {
  mkdirSync(join(ROOT, "assets/bgm"), { recursive: true });
  for (const [name, [src, af]] of Object.entries(DERIVED))
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      join(ROOT, src),
      "-af",
      af,
      join(ROOT, `assets/bgm/${name}.mp3`),
    ]);
}

/** hits: [sfx name, visual hit time, volume, align]. An effect's loudest 10 ms sits on the hit; "onset" starts the
 * file on the hit, "end" ends it there (a riser into a cut). */
function audioTags(p, hits) {
  const C = CUTS[p.cut];
  const tags = p.clips.map(
    (c) =>
      `<audio id="vo-${c.id}" src="${c.src}" data-start="${c.at}" data-duration="${c.len.toFixed(2)}" data-track-index="30" data-volume="1"></audio>`
  );
  tags.push(
    `<audio id="bgm" src="assets/bgm/bed-${p.cut}-${p.lang}.mp3" data-start="0" data-duration="${C.total}" data-track-index="31" data-volume="1"></audio>`
  );
  hits.forEach(([name, hit, volume, align], i) => {
    const file = `${(DERIVED[name] ? "assets/bgm/" : "assets/sfx/") + name}.mp3`;
    const { peak, duration } = peakOf(file);
    const start = Math.max(
      0,
      round(
        align === "onset" ? hit : align === "end" ? hit - duration : hit - peak
      )
    );
    tags.push(
      '<audio id="sfx-' +
        i +
        '" src="' +
        file +
        '" data-start="' +
        start.toFixed(3) +
        '" data-duration="' +
        Math.min(duration, C.total - start).toFixed(2) +
        '" data-track-index="' +
        (40 + i) +
        '" data-volume="' +
        volume +
        '"></audio>'
    );
  });
  return tags.join("\n      ");
}

/** The bed: the cut's own track from its first beat, ducked about 11 dB under each voice part, dipped for 150 ms on
 * each scene cut so the cut's hit is heard over the kick, lifted under the end card, faded over the last 1.2 s. */
function buildBed(p) {
  const C = CUTS[p.cut];
  const duck = p.clips
    .map(
      (c) =>
        `clip((t-${(c.at - 0.08).toFixed(2)})/0.1,0,1)*clip((${(c.at + c.len).toFixed(2)}-t)/0.25,0,1)`
    )
    .join("+");
  const bed = C.BED ?? [0.5, 0.37];
  const dip = Object.values(C.S)
    .filter((t) => t > 0)
    .map((c) => `between(t,${(c - 0.02).toFixed(2)},${(c + 0.13).toFixed(2)})`)
    .join("+");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    join(ROOT, `assets/music/${p.cut}.mp3`),
    "-filter_complex",
    `[0:a]atrim=${C.musicIn}:${C.musicIn + C.total},asetpts=PTS-STARTPTS,volume='(${bed[0]}-${bed[1]}*min(1,${duck}))*(1-0.45*min(1,${dip}))${C.BED ? "" : `*(1+0.2*gte(t,${C.S.end}))`}${C.DROP ? `*(1-0.9*between(t,${C.DROP},${C.DROP + 0.25}))` : ""}':eval=frame,afade=t=out:st=${C.total - 1.2}:d=1.2[out]`,
    "-map",
    "[out]",
    "-ar",
    "48000",
    "-b:a",
    "256k",
    join(ROOT, `assets/bgm/bed-${p.cut}-${p.lang}.mp3`),
  ]);
}

function css(W, H, L, theme) {
  const end = {
    sun: ["#f5c518", "#0a0a0a", "#f5c518"],
    ink: ["#0a0a0a", "#f5c518", "#0a0a0a"],
    paper: ["#f7f7f5", "#0a0a0a", "#f5c518"],
  }[theme];
  return `\n${[
    "* { margin: 0; padding: 0; box-sizing: border-box; }",
    `html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #0a0a0a; }`,
    '#root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #0a0a0a; font-family: "Source Sans 3 Variable", sans-serif; color: #0a0a0a; }',
    ".scene { position: absolute; inset: 0; overflow: hidden; }",
    ".cam { position: absolute; inset: 0; transform-origin: 50% 50%; }",
    ".ink { background: #0a0a0a; color: #f7f7f5; } .sun { background: #f5c518; } .paper { background: #f7f7f5; }",
    `.stage { position: absolute; inset: 0; perspective: ${L.persp}px; perspective-origin: 50% 45%; }`,
    ".stage > * { transform-style: preserve-3d; }",
    // The phone: a stack of rounded slabs for the titanium band, a black bezel, the screen with its island and a glare strip.
    `.phone { position: absolute; left: 0; top: 0; width: ${PH.w}px; height: ${PH.h}px; transform-style: preserve-3d; visibility: hidden; opacity: 0; }`,
    `.ph-shadow { position: absolute; inset: 9% 8%; border-radius: 90px; background: rgba(10,10,10,0.3); box-shadow: 0 0 110px 70px rgba(10,10,10,0.3); transform: translate3d(34px, 60px, -${PH.depth + 70}px); }`,
    ".ink .ph-shadow { background: rgba(0,0,0,0.6); box-shadow: 0 0 110px 70px rgba(0,0,0,0.6); }",
    ".ph-edge { position: absolute; inset: 0; border-radius: 108px; }",
    ".ph-front { position: absolute; inset: 0; border-radius: 108px; background: #0a0a0a; box-shadow: inset 0 0 0 5px #a39e94, inset 0 0 0 7px #55524c; }",
    `.ph-screen { position: absolute; left: ${PH.bezel}px; top: ${PH.bezel}px; width: ${SW}px; height: ${SH}px; border-radius: 88px; overflow: hidden; background: #0a0a0a; }`,
    ".ph-img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }",
    // A window over the part of the screen that moves when the Feed pages (between the status bar and the tab bar)
    // or a story is pushed (below the status bar): the two captures slide inside it, the bars stay put.
    `.ph-win { position: absolute; left: 0; right: 0; top: ${WIN.top * 100}%; overflow: hidden; z-index: 45; visibility: hidden; opacity: 0; }`,
    `.ph-win.k-swipe { bottom: ${WIN.bottom * 100}%; } .ph-win.k-slide { bottom: 0; }`,
    ".ph-pane { position: absolute; inset: 0; overflow: hidden; }",
    `.ph-pane img { position: absolute; left: 0; top: ${-Math.round(WIN.top * SH)}px; width: ${SW}px; height: ${SH}px; }`,
    ".ph-island { position: absolute; left: 50%; top: 1.45%; width: 28.5%; height: 3.85%; margin-left: -14.25%; border-radius: 999px; background: #000; }",
    ".ph-glare { position: absolute; top: -10%; bottom: -10%; left: 0; width: 60%; background: linear-gradient(100deg, rgba(255,255,255,0) 20%, rgba(255,255,255,0.26) 50%, rgba(255,255,255,0) 80%); }",
    // A piece of the screen that lifts off the glass: the same capture, clipped to one row.
    `.pop { position: absolute; left: ${PH.bezel}px; width: ${SW}px; overflow: hidden; border-radius: 26px; box-shadow: 0 30px 60px rgba(10,10,10,0.35); visibility: hidden; opacity: 0; }`,
    `.pop img { position: absolute; left: 0; width: ${SW}px; height: ${SH}px; }`,
    // A row of the list as a card of its own, outside the phone.
    ".card { position: absolute; overflow: hidden; border-radius: 28px; background: #fff; box-shadow: 0 24px 60px rgba(10,10,10,0.22); visibility: hidden; opacity: 0; }",
    ".card img { position: absolute; left: 0; }",
    ".shared { position: absolute; left: 0; top: 0; border-radius: 26px; overflow: hidden; box-shadow: 0 40px 90px rgba(0,0,0,0.5); visibility: hidden; opacity: 0; }",
    ".shared img { display: block; width: 100%; }",
    // Columns of the Today list rushing past.
    ".streams { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }",
    ".stream { position: absolute; }",
    ".stream img { display: block; width: 100%; }",
    '.num { position: absolute; font-family: "EB Garamond Variable", serif; font-weight: 500; line-height: 0.8; letter-spacing: -0.04em; color: #f5c518; white-space: nowrap; }',
    ".sun .num { color: #0a0a0a; }",
    ".rig { position: absolute; inset: 0; transform-style: preserve-3d; }",
    ".band { position: absolute; right: 0; top: 0; }",
    // The ink the count and the line sit on, over the rushing list.
    `.scrim { position: absolute; inset: 0; background: ${H > W ? "linear-gradient(rgba(10,10,10,0.9) 30%, rgba(10,10,10,0) 62%)" : "linear-gradient(90deg, rgba(10,10,10,0.92) 28%, rgba(10,10,10,0) 74%)"}; }`,
    ".sun .band { background: linear-gradient(#f5c518 calc(100% - 110px), rgba(245,197,24,0)); } .paper .band { background: linear-gradient(#f7f7f5 calc(100% - 110px), rgba(247,247,245,0)); } .ink .band { background: linear-gradient(#0a0a0a calc(100% - 110px), rgba(10,10,10,0)); }",
    // Kinetic type.
    '.type { position: absolute; font-family: "EB Garamond Variable", serif; font-weight: 500; line-height: 1.0; letter-spacing: -0.02em; }',
    ".type .row { display: block; overflow: hidden; padding: 0.04em 0.06em 0.14em; margin: -0.04em -0.06em -0.14em; white-space: nowrap; }",
    ".type .w { display: inline-block; position: relative; isolation: isolate; }",
    ".type .em { font-style: italic; }",
    ".type .mk { position: absolute; left: -0.15em; right: -0.15em; top: 0.14em; bottom: -0.1em; background: #f5c518; transform-origin: 0 50%; z-index: -1; }",
    ".sun .type .mk { background: #f7f7f5; } .ink .type .mk { background: #f5c518; } .ink .type .w:has(.mk) { color: #0a0a0a; }",
    '.slam { position: absolute; left: 0; right: 0; text-align: center; font-family: "EB Garamond Variable", serif; font-weight: 600; line-height: 1; letter-spacing: -0.03em; color: #0a0a0a; white-space: nowrap; }',
    ".slam-row { display: block; margin-bottom: 0.22em; }",
    ".slam b { display: inline-block; font-weight: inherit; background: #f5c518; padding: 0.02em 0.2em 0.24em; margin: 0 0.1em; border-radius: 0.08em; visibility: hidden; opacity: 0; }",
    // End card.
    `.end-ground { background: ${end[0]}; color: ${end[1]}; }`,
    ".end { position: absolute; }",
    `.end .logo { display: inline-block; width: ${L.end.logo}px; height: ${L.end.logo}px; }`,
    ".logo svg { width: 100%; height: 100%; display: block; }",
    theme === "ink"
      ? ".end .logo svg rect { fill: #f5c518; } .end .logo svg path { fill: #0a0a0a; }"
      : ".end .logo svg rect { fill: #0a0a0a; } .end .logo svg path { fill: #f5c518; }",
    `.url { margin-top: 36px; font-weight: 800; font-size: ${L.end.url}px; line-height: 1; letter-spacing: -0.035em; white-space: nowrap; }`,
    `.url .c { position: relative; display: inline-block; isolation: isolate; margin-left: ${L.end.gap ?? 0.045}em; }`,
    // "/ios" twice: once on the ground, and an inverted copy above it that a clip-path reveals from the left.
    `.url .c2 { position: absolute; inset: 0.04em -0.06em -0.06em -0.015em; background: ${end[1]}; border-radius: 0.1em; overflow: hidden; }`,
    `.url .c2 b { position: absolute; left: 0.015em; top: -0.04em; font-weight: inherit; color: ${end[0]}; }`,
    theme === "paper"
      ? ".url .c2 { background: #f5c518; } .url .c2 b { color: #0a0a0a; }"
      : "",
    `.sub { margin-top: 40px; font-weight: 700; font-size: ${L.end.sub}px; letter-spacing: -0.01em; }`,
    `.note { display: inline-block; margin-top: 24px; padding: 12px 28px; border-radius: 999px; background: ${end[1]}; color: ${end[0]}; font-weight: 700; font-size: ${Math.round(L.end.sub * 0.62)}px; }`,
    ".grain { position: absolute; inset: -128px; pointer-events: none; opacity: 0.09; mix-blend-mode: overlay; background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.6 -0.3'/%3E%3C/filter%3E%3Crect width='256' height='256' filter='url(%23n)'/%3E%3C/svg%3E\"); }",
  ]
    .filter(Boolean)
    .map((l) => `      ${l}`)
    .join("\n")}\n`;
}

/** One phone. screens: capture names stacked in its screen, first on top. pops: rows that can lift off the glass,
 * each { id, of (index into screens), y0, y1 } with y as a fraction of the capture's height. */
function phone(id, screens, pops = [], wins = []) {
  const edges = Array.from({ length: PH.layers }, (_, i) => {
    const k = i / (PH.layers - 1);
    const v =
      i === 0
        ? 70
        : i < 3
          ? 190
          : i > PH.layers - 3
            ? 60
            : Math.round(150 - 40 * k);
    const z = -Math.round((i + 1) * (PH.depth / PH.layers));
    return `<i class="ph-edge" style="transform:translateZ(${z}px);background:rgb(${v},${v - 3},${v - 9})"></i>`;
  })
    .reverse()
    .join("");
  const imgs = screens
    .map(
      (s, i) =>
        `<img class="ph-img" id="${id}-s${i}" src="${live(s)}" alt="" style="z-index:${screens.length - i}">`
    )
    .join("");
  const lifted = pops
    .map(
      (q) =>
        `<div class="pop" id="${q.id}" style="top:${Math.round(PH.bezel + q.y0 * SH)}px;height:${Math.round((q.y1 - q.y0) * SH)}px"><img src="${live(screens[q.of])}" alt="" style="top:${-Math.round(q.y0 * SH)}px"></div>`
    )
    .join("");
  const moving = wins
    .map(
      ([i, kind]) =>
        `<div class="ph-win k-${kind}" id="${id}-win${i}"><div class="ph-pane" id="${id}-wa${i}"><img src="${live(screens[i])}" alt=""></div><div class="ph-pane" id="${id}-wb${i}"><img src="${live(screens[i + 1])}" alt=""></div></div>`
    )
    .join("");
  return (
    '<div class="phone" id="' +
    id +
    '"><div class="ph-shadow"></div>' +
    edges +
    '<div class="ph-front"><div class="ph-screen">' +
    imgs +
    moving +
    '<div class="ph-island" style="z-index:52"></div><div class="ph-glare" id="' +
    id +
    '-glare" style="z-index:51"></div></div></div>' +
    lifted +
    "</div>"
  );
}

/** A block of kinetic type. Font size shrinks to fit the widest row. */
const fit = (rows, box) =>
  Math.round(
    Math.min(
      box.base,
      box.w /
        (Math.max(...rows.map((r) => r.map((w) => w.text).join(" ").length)) *
          0.45)
    )
  );
function typeBlock(id, rows, box, size = fit(rows, box), attrs = "") {
  const body = rows
    .map(
      (r) =>
        `<span class="row">${r.map((w) => `<span class="w${w.em ? " em" : ""}" id="${id}-w${w.i}">${w.mark ? `<i class="mk" id="${id}-m${w.i}"></i>` : ""}${w.text}</span>`).join(" ")}</span>`
    )
    .join("");
  return `<p class="type" id="${id}"${attrs} style="left:${box.x}px;top:${box.y}px;width:${box.w}px;font-size:${size}px;text-align:${box.align ?? "left"}">${body}</p>`;
}
const clip = (id, cls, from, to, track, body) =>
  `<div id="${id}" class="clip scene ${cls}" data-start="${from}" data-duration="${+(to - from).toFixed(3)}" data-track-index="${track}" data-track-kind="graphics">\n        ${body}\n      </div>`;
const scene = (id, cls, from, to, track, inner) =>
  clip(
    `s-${id}`,
    cls,
    from,
    to,
    track,
    `<div class="cam" id="${id}-cam">${inner}</div>`
  );
/** 9:16 only: a band of the ground under the type, so a phone punched in on a row low on its screen passes under the line instead of through it. */
const band = (tall, box, ...blocks) =>
  tall
    ? `<div class="band" style="left:${box.band ?? 0}px;height:${Math.round(box.y + Math.max(...blocks.map((rows) => rows.length * fit(rows, box))) + 150)}px"></div>`
    : "";
const stage = (...phones) =>
  `<div class="stage"><div class="rig">${phones.join("")}</div></div>`;
const swipes = (n) => Array.from({ length: n }, (_, i) => [i, "swipe"]);
function endScene(p, L, from, total, track, screen) {
  const E = L.end;
  const box =
    E.align === "center"
      ? `left:0;right:0;top:${E.logoY}px;text-align:center`
      : `left:${E.x}px;top:${E.logoY}px;text-align:left`;
  return scene(
    "end",
    `end-ground${CUTS[p.cut].theme === "ink" ? " ink" : ""}`,
    from,
    total,
    track,
    stage(phone("p-end", [screen])) +
      '<div class="end" style="' +
      box +
      '"><div class="logo" id="end-logo">' +
      logoSvg +
      '</div><p class="url" id="end-url">aidr.today<span class="c">/ios<span class="c2" id="end-mk"><b>/ios</b></span></span></p><p class="sub" id="end-sub">' +
      p.script.end.sub +
      '</p><p><span class="note" id="end-note">' +
      p.script.end.note +
      "</span></p></div>"
  );
}
const streams = (L, lang, id = "stream") =>
  `<div class="streams" id="${id}s" style="transform:rotate(${L.streams.rot}deg)">${Array.from(
    { length: L.streams.cols },
    (_, i) => {
      const x =
        (i - (L.streams.cols - 1) / 2) * (L.streams.w + L.streams.gap) -
        L.streams.w / 2;
      const img = `<img src="${live(`stream-${lang}`)}" alt="">`;
      return `<div class="stream" id="${id}-${i}" style="left:${x}px;top:${L.streams.top - ((i * 317) % 700)}px;width:${L.streams.w}px;opacity:${L.streams.opacity}">${img.repeat(5)}</div>`;
    }
  ).join("")}</div>`;
// Today list rows 01 to 03 and the Feed cover's four top stories, as fractions of the capture's height.
const ROWS = [
  [0.3413, 0.4539],
  [0.4539, 0.5664],
  [0.5664, 0.6789],
];
const COVER = [
  [0.378, 0.474],
  [0.483, 0.579],
  [0.588, 0.684],
  [Math.LN2, 0.789],
];
const END_TALL = {
  logo: 170,
  logoY: 300,
  url: 124,
  sub: 60,
  x: 540,
  align: "center",
  phone: { cx: 540, cy: 1580, w: 560, ry: -10, rx: 14, rz: -3 },
};
const END_WIDE = {
  logo: 150,
  logoY: 240,
  url: 168,
  sub: 64,
  x: 150,
  align: "left",
  phone: { cx: 1580, cy: 580, w: 400, ry: -22, rx: 8, rz: -3 },
};

// ---- tour -------------------------------------------------------------------------------------------------------
function tour(W, H, p) {
  const { S, total } = CUTS.tour;
  const tall = H > W,
    lang = p.lang,
    vi = lang === "vi";
  const side = (left, extra = {}) =>
    tall
      ? { x: 90, y: 250, w: 900, base: 150, cols: 17, ...extra }
      : left
        ? { x: 150, y: 300, w: 800, base: 170, cols: 15, ...extra }
        : { x: 960, y: 300, w: 820, base: 170, cols: 15, ...extra };
  const ph = (left, extra = {}) =>
    tall
      ? {
          cx: 560,
          cy: 1440,
          w: 640,
          ry: left ? 10 : -10,
          rx: 5,
          rz: left ? -1 : 1,
          ...extra,
        }
      : {
          cx: left ? 480 : 1440,
          cy: 560,
          w: 470,
          ry: left ? 16 : -16,
          rx: 5,
          rz: left ? -1 : 1,
          ...extra,
        };
  // 9:16: the phone's top sits just under the line when the row is high on the screen; lower rows bring the phone up under it.
  const punch = (left, focus, w) =>
    tall
      ? {
          cx: 540,
          cy: Math.min(1230, Math.round(640 + focus * 1729)),
          w: 820,
          focus,
          ry: left ? 5 : -5,
          rx: 6,
          rz: left ? -1 : 1,
        }
      : {
          cx: left ? 500 : 1420,
          cy: 560,
          w: w ?? 760,
          focus,
          ry: left ? 9 : -9,
          rx: 5,
          rz: left ? -1 : 1,
        };
  const L = {
    tall,
    persp: tall ? 2000 : 2200,
    end: { ...(tall ? END_TALL : END_WIDE), gap: 0.1 },
    feed: { type: side(true), phone: ph(false, { w: tall ? 640 : 500 }) },
    today: {
      type: side(false),
      phone: ph(true, tall ? { cy: 1340, w: 600 } : {}),
      chips: punch(true, tall ? 0.5 : 0.6, 700),
      // The search results end at the third row in frame.
      search: tall
        ? { ...punch(true, 0.16), w: 980, cy: 990 }
        : punch(true, 0.16, 700),
      dx: 0,
    },
    // The card takes the phone's place and the phone leaves the frame, so one card is on screen.
    share: {
      type: side(true),
      phone: ph(false, tall ? { cx: 660 } : {}),
      card: tall
        ? { cx: 540, cy: 1090, w: 480, rz: -4 }
        : { cx: 1440, cy: 560, w: 460, rz: -4 },
      out: tall ? ph(false, { cx: 660, cy: 2700 }) : ph(false, { cx: 2500 }),
    },
    archive: {
      type: side(false),
      phone: ph(true),
      day: punch(true, tall ? 0.26 : 0.32, 640),
    },
    // English: framed on the time and the switches under it.
    notify: {
      type: side(true),
      phone: vi
        ? punch(false, 0.33)
        : tall
          ? { ...punch(false, 0.33), cy: 1325 }
          : punch(false, 0.38, 900),
    },
    // 9:16 Vietnamese: the rows sit low on these two screens, so the phone is smaller and whole under the line.
    offline: {
      type: side(false),
      phone:
        vi && tall
          ? { cx: 540, cy: 1466, w: 700, ry: 5, rx: 6, rz: -1 }
          : punch(true, vi ? 0.56 : 0.17, 780),
    },
    lang: { type: side(true, { cols: 10 }), phone: punch(false, 0.24) },
    signin: {
      type: side(false),
      phone:
        vi && tall
          ? { cx: 540, cy: 1330, w: 600, ry: 5, rx: 6, rz: -1 }
          : punch(true, vi ? 0.74 : 0.3),
    },
  };
  const feed = vi
    ? ["brief-cover-vi", "brief-story-vi"]
    : ["brief-cover-en", "brief-story-en", "brief-story-plain-en"];
  const T = {
    t1: p.spoken("l1", L.feed.type.cols),
    t2a: p.spoken("l2", L.today.type.cols, 0),
    t2b: p.spoken("l2", L.today.type.cols, 1),
    t3: p.spoken("l3", L.share.type.cols),
    t4: p.spoken("l4", L.archive.type.cols),
    c1: p.silent("notify", L.notify.type.cols, S.notify),
    c2: p.silent("offline", L.offline.type.cols, S.offline),
    c3: p.silent("lang", L.lang.type.cols, S.lang, [1, S.lang + 0.5]),
    c4: p.silent("signin", L.signin.type.cols, S.signin),
  };
  // "Search" is spoken as the search screen arrives; the topic chip filters the list a bar later.
  const find = p.wordAt("l2", p.script.lines[1].split);
  const cue = {
    feed: vi ? [1.25] : [1.0, 2.0],
    find,
    chip: 6.5,
    sheet: S.share + 1,
    blue: S.share + 1.5,
    card: S.share + 2,
    cal: p.wordAt("l4", 4),
    day: S.archive + 2.5,
    flip: S.lang + 0.5,
    slash: p.said("l5", p.script.slash),
  };
  const pops = ROWS.map(([y0, y1], i) => ({ id: `row-${i}`, of: 0, y0, y1 }));
  const archive = [
    `archive-weeks-${lang}`,
    `archive-calendar-${lang}`,
    `archive-day-${lang}`,
  ];
  const body = [
    scene(
      "feed",
      "sun",
      S.feed,
      S.today,
      1,
      stage(phone("p-feed", feed, [], swipes(feed.length - 1))) +
        typeBlock("t1", T.t1, L.feed.type)
    ),
    scene(
      "today",
      "paper",
      S.today,
      S.share,
      2,
      stage(
        phone(
          "p-today",
          [`today-top-${lang}`, `today-search-${lang}`, `today-chip-${lang}`],
          pops
        )
      ) +
        band(tall, L.today.type, T.t2a, T.t2b) +
        typeBlock("t2a", T.t2a, L.today.type) +
        typeBlock(
          "t2b",
          T.t2b,
          L.today.type,
          undefined,
          " data-layout-allow-overlap"
        )
    ),
    scene(
      "share",
      "ink",
      S.share,
      S.archive,
      3,
      stage(
        phone("p-share", [
          `story-summary-${lang}`,
          `story-share-composer-1-${lang}`,
          `story-share-composer-2-${lang}`,
        ]),
        `<div class="shared" id="shared" style="width:${L.share.card.w}px"><img src="${live(`story-share-card-${lang}`)}" alt=""></div>`
      ) + typeBlock("t3", T.t3, L.share.type)
    ),
    scene(
      "archive",
      "sun",
      S.archive,
      S.notify,
      4,
      stage(phone("p-arch", archive)) +
        band(tall, L.archive.type, T.t4) +
        typeBlock("t4", T.t4, L.archive.type)
    ),
    scene(
      "notify",
      "paper",
      S.notify,
      S.offline,
      5,
      stage(
        phone("p-notify", [vi ? "settings-notify-vi" : "settings-storage-en"])
      ) +
        band(tall, L.notify.type, T.c1) +
        typeBlock("c1", T.c1, L.notify.type)
    ),
    scene(
      "offline",
      "ink",
      S.offline,
      S.lang,
      6,
      stage(
        phone(
          "p-off",
          [vi ? "account-signed-out-vi" : "today-offline"],
          vi ? [] : [{ id: "off-line", of: 0, y0: 0.128, y1: 0.162 }]
        )
      ) +
        band(tall, L.offline.type, T.c2) +
        typeBlock("c2", T.c2, L.offline.type)
    ),
    scene(
      "lang",
      "sun",
      S.lang,
      S.signin,
      7,
      stage(
        phone("p-lang", [
          "settings-language-first-en",
          "settings-language-switched-vi",
        ])
      ) +
        band(tall, L.lang.type, T.c3) +
        typeBlock("c3", T.c3, L.lang.type)
    ),
    scene(
      "signin",
      "paper",
      S.signin,
      S.end,
      8,
      stage(phone("p-sign", [`account-signed-out-${lang}`])) +
        band(tall, L.signin.type, T.c4) +
        typeBlock("c4", T.c4, L.signin.type)
    ),
    endScene(p, L, S.end, total, 9, `brief-cover-${lang}`),
  ];
  // Every effect has a picture event on its frame: a page on each swipe or tab change, a pop on a lift or a punch-in,
  // a blip on a swap inside one screen, the click when the card leaves, a hit or slam on each cut.
  const hits = [
    ...cue.feed.map((t) => ["page", t + 0.033, 0.7]),
    ["hit2", S.today, 0.45],
    ["pop", S.today + 0.27, 0.7],
    ["blip", cue.find - 0.1, 0.7],
    ["blip", cue.chip, 0.6],
    ["slam", S.share, 0.6],
    ["page", cue.sheet, 0.6],
    ["blip", cue.blue, 0.6],
    ["click", cue.card, 0.8, "onset"],
    ["thud", S.archive, 0.5],
    ["page", cue.cal, 0.7],
    ["page", cue.day, 0.7],
    ["pop", cue.day + 0.45, 0.5],
    ["chime", S.notify, 0.55],
    ["hit2", S.offline, 0.45],
    ...(vi ? [] : [["pop", S.offline + 0.35, 0.5]]),
    ["slam", S.lang, 0.55],
    ["blip", cue.flip, 0.8],
    ["thud", S.signin, 0.5],
    ["swell", S.end, 0.5],
    ["drop", S.end, 0.5],
    ["sting2", S.end + 0.067, 0.28],
    ["blip", cue.slash, 0.8],
  ];
  return { L, T, cue, body, hits, cfg: { vi } };
}

// ---- news -------------------------------------------------------------------------------------------------------
function news(W, H, p) {
  const { S, total } = CUTS.news;
  const tall = H > W,
    lang = p.lang,
    vi = lang === "vi";
  const L = tall
    ? {
        tall,
        persp: 2000,
        end: { ...END_TALL, gap: 0.1 },
        streams: {
          cols: 3,
          w: 420,
          gap: 36,
          rot: -8,
          top: -1500,
          opacity: 0.65,
        },
        num: { x: 80, y: 250, size: 300 },
        line: { x: 90, y: 540, w: 900, base: 108, cols: 18 },
        line2: { x: 90, y: 540, w: 900, base: 108, cols: 18 },
        eight: { cx: 540, cy: 1290, w: 460, ry: -6, rx: 5, rz: 1 },
        dx: 0,
        rank: {
          type: {
            x: 90,
            y: 240,
            w: 900,
            base: vi ? 88 : 100,
            cols: vi ? 24 : 20,
          },
          phone: { cx: 540, cy: 1740, w: 520, ry: 0, rx: 12, rz: 0 },
          card: { x: 90, w: 900, y: [480, 716, 952] },
          story: {
            cx: 540,
            cy: 1330,
            w: 900,
            focus: 0.3,
            ry: -4,
            rx: 6,
            rz: 1,
          },
          sources: {
            cx: 540,
            cy: 1330,
            w: 980,
            focus: 0.375,
            ry: -4,
            rx: 6,
            rz: 1,
          },
        },
        caught: {
          type: { x: 90, y: 250, w: 900, base: 130, cols: 13 },
          phone: { cx: 560, cy: 1490, w: 640, ry: -10, rx: 5, rz: 1 },
          punch: {
            cx: 540,
            cy: 1380,
            w: 900,
            focus: 0.3,
            ry: -6,
            rx: 8,
            rz: 2,
          },
        },
      }
    : {
        tall,
        persp: 2200,
        end: { ...END_WIDE, gap: 0.1 },
        streams: {
          cols: 5,
          w: 420,
          gap: 40,
          rot: -8,
          top: -1300,
          opacity: 0.65,
        },
        num: { x: 130, y: 130, size: 520 },
        line: { x: 150, y: 640, w: 1300, base: 132, cols: 22 },
        line2: { x: 150, y: 640, w: 880, base: 132, cols: 15 },
        eight: { cx: 1420, cy: 548, w: 470, ry: -14, rx: 5, rz: 1 },
        dx: -50,
        rank: {
          type: {
            x: 800,
            y: 70,
            w: 980,
            base: vi ? 96 : 108,
            cols: vi ? 22 : 18,
          },
          phone: { cx: 380, cy: 560, w: 440, ry: 16, rx: 5, rz: -1 },
          card: { x: 800, w: 920, y: [310, 545, 780] },
          story: {
            cx: 400,
            cy: 540,
            w: 620,
            focus: 0.3,
            ry: 10,
            rx: 5,
            rz: -1,
          },
          sources: {
            cx: 400,
            cy: 590,
            w: 720,
            focus: 0.375,
            ry: 8,
            rx: 5,
            rz: -1,
          },
        },
        caught: {
          type: { x: 150, y: 300, w: 860, base: 170, cols: 14 },
          phone: { cx: 1420, cy: 560, w: 470, ry: -16, rx: 5, rz: 1 },
          punch: {
            cx: 1440,
            cy: 560,
            w: 760,
            focus: 0.3,
            ry: -12,
            rx: 8,
            rz: 2,
          },
        },
      };
  const T = {
    t1: p.spoken("l1", L.line.cols),
    t2: p.spoken("l2", L.line2.cols),
    t3: p.spoken("l3", L.rank.type.cols),
    t4: p.spoken("l4", L.caught.type.cols),
  };
  // The second swipe waits for the first to rest; the punch-in waits for the second.
  const done = Math.max(
    p.wordAt("l4", vi ? 3 : 4),
    S.caught + (vi ? 1.5 : 1.1)
  );
  const cue = {
    seventy: p.wordAt("l1", 3),
    rows: [0, 1, 2, 3].map((i) => round(S.eight + 1 + i * 0.133)),
    cards: [S.rank, S.rank + 0.25, S.rank + 0.5],
    story: S.rank + 2,
    sources: S.rank + 2.5,
    page: S.caught + 0.5,
    done,
    punch: Math.max(S.caught + 2, Math.ceil((done + 0.5) * 2) / 2),
    slash: p.said("l5", p.script.slash),
  };
  const ch = Math.round(
    (L.rank.card.w * (ROWS[0][1] - ROWS[0][0]) * 2622) / 1206
  );
  // Where each card starts: over its own row in the phone, at the row's size.
  const k = L.rank.phone.w / PH.w;
  cue.from = ROWS.map(([y0, y1], i) => ({
    x: Math.round(L.rank.phone.cx - (L.rank.card.x + L.rank.card.w / 2)),
    y: Math.round(
      L.rank.phone.cy +
        ((y0 + y1) / 2 - 0.5) * SH * k -
        (L.rank.card.y[i] + ch / 2)
    ),
    scale: +((SW * k) / L.rank.card.w).toFixed(3),
  }));
  const typeEnd = L.rank.type.y + T.t3.length * fit(T.t3, L.rank.type);
  if (typeEnd > L.rank.card.y[0] - 10)
    throw new Error(
      `news ${lang} ${tall ? "9:16" : "16:9"}: the rank line ends at ${typeEnd}, on the first card at ${L.rank.card.y[0]}`
    );
  const cards = ROWS.map(
    ([y0], i) =>
      `<div class="card" id="card-${i}" style="left:${L.rank.card.x}px;top:${L.rank.card.y[i]}px;width:${L.rank.card.w}px;height:${ch}px"><img src="${live(`today-top-${lang}`)}" alt="" style="width:${L.rank.card.w}px;top:${-Math.round((y0 * L.rank.card.w * 2622) / 1206)}px"></div>`
  ).join("");
  const numeral = (id, text) =>
    `<div class="num" id="${id}" style="left:${L.num.x}px;top:${L.num.y}px;font-size:${L.num.size}px">${text}</div>`;
  const feed = [
    `brief-cover-${lang}`,
    vi ? "brief-story-vi" : "brief-story-plain-en",
    `brief-end-${lang}`,
  ];
  const body = [
    scene(
      "flood",
      "ink",
      S.flood,
      S.eight,
      1,
      `${streams(L, lang)}<div class="scrim"></div>${numeral("count", "31")}${typeBlock("t1", T.t1, L.line)}`
    ),
    scene(
      "eight",
      "sun",
      S.eight,
      S.rank,
      2,
      stage(
        phone(
          "p-eight",
          [`brief-cover-${lang}`],
          COVER.map(([y0, y1], i) => ({ id: `top-${i}`, of: 0, y0, y1 }))
        )
      ) +
        numeral("eight", "8") +
        typeBlock("t2", T.t2, L.line2)
    ),
    scene(
      "rank",
      "paper",
      S.rank,
      S.caught,
      3,
      stage(
        phone(
          "p-rank",
          [`today-top-${lang}`, `story-summary-${lang}`],
          [],
          [[0, "slide"]]
        )
      ) +
        band(tall, L.rank.type, T.t3) +
        cards +
        typeBlock("t3", T.t3, L.rank.type)
    ),
    scene(
      "caught",
      "sun",
      S.caught,
      S.end,
      4,
      stage(phone("p-up", feed, [], swipes(2))) +
        band(tall, L.caught.type, T.t4) +
        typeBlock("t4", T.t4, L.caught.type)
    ),
    endScene(p, L, S.end, total, 5, `brief-cover-${lang}`),
  ];
  const hits = [
    ["rushin", S.eight, 0.4, "end"], // The tap lands on the frame the count first reads 70: the cubic ease-out rounds up to it before the tween ends.
    [
      "tap",
      Math.ceil((cue.seventy + 0.1) * (1 - Math.cbrt(0.5 / 39)) * FPS) / FPS,
      0.9,
    ],
    ["slam", S.eight, 0.8],
    ["pop", cue.rows[0] + 0.05, 0.55],
    ["pop", cue.rows[2] + 0.05, 0.45],
    ["hit2", S.rank, 0.45],
    ["page", cue.cards[0] + 0.05, 0.6],
    ["page", cue.cards[1] + 0.05, 0.6],
    ["page", cue.cards[2] + 0.05, 0.6],
    ["swipe", cue.story + 0.05, 0.7],
    ["pop", cue.sources + 0.033, 0.5],
    ["slam", S.caught, 0.6],
    ["page", cue.page + 0.033, 0.7],
    ["page", cue.done + 0.033, 0.7],
    ["chime", cue.punch + 0.05, 0.5],
    ["swell", S.end, 0.5],
    ["drop", S.end, 0.5],
    ["sting2", S.end + 0.067, 0.28],
    ["blip", cue.slash, 0.8],
  ];
  return { L, T, cue, body, hits, cfg: { vi } };
}

// ---- hook -------------------------------------------------------------------------------------------------------
function hook(W, H, p) {
  const { S, total } = CUTS.hook;
  const tall = H > W,
    lang = p.lang,
    vi = lang === "vi";
  const L = tall
    ? {
        tall,
        persp: 2000,
        end: END_TALL,
        streams: {
          cols: 2,
          w: 640,
          gap: 40,
          rot: -6,
          top: -1900,
          opacity: 0.7,
        },
        slam: { y: 720, size: 124 },
        stop: {
          type: { x: 90, y: 240, w: 900, base: 150, cols: 14 },
          phone: {
            cx: 540,
            cy: 1290,
            w: 540,
            focus: 0.58,
            ry: -6,
            rx: 5,
            rz: 1,
          },
        },
        dx: 0,
        pass: {
          type: { x: 90, y: 260, w: 900, base: 170, cols: 15 },
          a: { cx: 540, cy: 1440, w: 820, focus: 0.5, ry: 6, rx: 12, rz: -4 },
          b: { cx: 540, cy: 1320, w: 820, focus: 0.4, ry: -6, rx: 12, rz: 4 },
          c: { cx: 540, cy: 1160, w: 820, focus: 0.3, ry: 4, rx: 10, rz: -2 },
        },
      }
    : {
        tall,
        persp: 2200,
        end: END_WIDE,
        streams: {
          cols: 4,
          w: 560,
          gap: 44,
          rot: -6,
          top: -1500,
          opacity: 0.7,
        },
        slam: { y: 300, size: 200 },
        stop: {
          type: { x: 150, y: 270, w: 900, base: 200, cols: 14 },
          phone: { cx: 1420, cy: 548, w: 480, ry: -14, rx: 5, rz: 1 },
        },
        dx: -50,
        // Pass a is the Feed cover again, close: "8 stories · 2 min read" and the rows under it.
        pass: {
          type: { x: 150, y: 330, w: 860, base: 190, cols: 9 },
          a: { cx: 1440, cy: 540, w: 800, focus: 0.5, ry: -12, rx: 12, rz: -4 },
          b: { cx: 1440, cy: 540, w: 800, focus: 0.3, ry: -10, rx: 12, rz: 4 },
          c: {
            cx: 1440,
            cy: 560,
            w: 800,
            focus: 0.28,
            ry: -12,
            rx: 10,
            rz: -2,
          },
        },
      };
  // Line 1 builds on screen in two rows of yellow blocks, each block on its spoken word, and stays whole.
  const l1 = p.script.lines[0].text.split(/\s+/);
  const rows = vi
    ? [
        [[0, 1]],
        [
          [2, 3],
          [4, 5],
        ],
      ]
    : [
        [[0], [1]],
        [[2, 3], [4]],
      ];
  let k = 0;
  const slams = [];
  const slamRows = rows
    .map(
      (row) =>
        `<span class="slam-row">${row
          .map((g) => {
            const s = { id: `slam-${k++}`, at: p.wordAt("l1", g[0]) };
            slams.push(s);
            return `<b id="${s.id}">${g.map((i) => l1[i]).join(" ")}</b>`;
          })
          .join("")}</span>`
    )
    .join("");
  const l3 = p.script.lines[2];
  const [g0, g1] = l3.groups;
  const T = {
    t2a: p.spoken("l2", L.stop.type.cols, 0),
    t2b: p.spoken("l2", L.stop.type.cols, 1),
    t3a: p.spoken("l3", L.pass.type.cols, [0, g0]),
    t3b: p.spoken("l3", L.pass.type.cols, [g0, g1]),
    t3c: p.spoken("l3", L.pass.type.cols, [g1, 99]),
  };
  // The first pass is short: each of its words is set at least 0.6 s before the cut, the last one first in line.
  T.t3a.flat().forEach((w, i, a) => {
    w.at = Math.min(w.at, S.summed - 0.6 - 0.1 * (a.length - 1 - i));
  });
  const cue = {
    slams,
    rows: [0, 1, 2, 3].map((i) => round(3.6 + 0.4 * i)),
    slash: p.said("l4", p.script.slash),
  };
  const body = [
    scene(
      "scroll",
      "paper",
      S.scroll,
      S.stop,
      1,
      `${streams(L, lang)}<div class="slam" style="top:${L.slam.y}px;font-size:${L.slam.size}px">${slamRows}</div>`
    ),
    scene(
      "stop",
      "sun",
      S.stop,
      S.ranked,
      2,
      stage(
        phone(
          "p-stop",
          [`brief-cover-${lang}`],
          COVER.map(([y0, y1], i) => ({ id: `top-${i}`, of: 0, y0, y1 }))
        )
      ) +
        typeBlock("t2a", T.t2a, L.stop.type) +
        typeBlock("t2b", T.t2b, {
          ...L.stop.type,
          y: L.stop.type.y + Math.round(fit(T.t2a, L.stop.type) * 1.12),
          base: L.stop.type.base * 0.62,
        })
    ),
    scene(
      "ranked",
      "paper",
      S.ranked,
      S.summed,
      3,
      stage(phone("p-a", [`brief-cover-${lang}`])) +
        band(tall, L.pass.type, T.t3a) +
        typeBlock("t3a", T.t3a, L.pass.type)
    ),
    scene(
      "summed",
      "ink",
      S.summed,
      S.done,
      4,
      stage(phone("p-b", [vi ? "story-summary-vi" : "brief-story-plain-en"])) +
        band(tall, L.pass.type, T.t3b) +
        typeBlock("t3b", T.t3b, L.pass.type)
    ),
    scene(
      "done",
      "sun",
      S.done,
      S.end,
      5,
      stage(phone("p-c", [`brief-end-${lang}`])) +
        band(tall, L.pass.type, T.t3c) +
        typeBlock("t3c", T.t3c, L.pass.type)
    ),
    endScene(p, L, S.end, total, 6, `brief-end-${lang}`),
  ];
  const hits = [
    // The hits under a spoken word stay under it: "Stop.", "in two" and "Done." start on their cuts.
    ["rushin", S.stop, 0.35, "end"],
    ["tap", 0, 0.9],
    ...slams.slice(1).map((s) => ["tap", s.at - 0.067, 0.9]),
    ["slam", S.stop, 0.65],
    ...cue.rows.map((t) => ["pop", t + 0.05, 0.6]),
    ["hit2", S.ranked, 0.4],
    ["slam", S.summed, 0.25],
    ["hit2", S.done, 0.15],
    ["drop", S.end, 0.5],
    ["sting2", S.end + 0.067, 0.28],
    ["blip", cue.slash, 0.8],
  ];
  return { L, T, cue, body, hits, cfg: { vi } };
}
const FILMS = { tour, news, hook };

function html(cut, W, H, p) {
  const C = CUTS[cut];
  const f = FILMS[cut](W, H, p);
  const cfg = {
    W,
    H,
    S: C.S,
    L: f.L,
    TOTAL: C.total,
    FPS,
    PH,
    WIN: { h: Math.round((1 - WIN.top - WIN.bottom) * SH), w: SW },
    T: f.T,
    cue: f.cue,
    ...f.cfg,
  };
  return (
    '<!doctype html>\n<html lang="' +
    p.lang +
    '">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=' +
    W +
    ", height=" +
    H +
    '" />\n' +
    '    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js" integrity="sha384-sG0Hv1tP1lZCk9KQmrIbY/XNwi+OY84GQqhMscbnsoBFqAz8KNCil1kvfL3Hbbk2" crossorigin="anonymous"></script>\n    <style>\n' +
    FONTS +
    css(W, H, f.L, C.theme) +
    "    </style>\n  </head>\n  <body>\n" +
    '    <div id="root" data-composition-id="main" data-start="0" data-duration="' +
    C.total +
    '" data-width="' +
    W +
    '" data-height="' +
    H +
    '">\n\n      ' +
    [
      ...f.body,
      `<div id="s-grain" class="clip scene" data-start="0" data-duration="${C.total}" data-track-index="20" data-track-kind="graphics"><div class="grain" id="grain"></div></div>`,
      audioTags(p, f.hits),
    ].join("\n      ") +
    "\n    </div>\n    <script>\n(() => {\nconst CFG = " +
    JSON.stringify(cfg) +
    ";\n" +
    read("scripts/cuts-lib.js") +
    read(`scripts/cut-${cut}.js`) +
    "\nfinish();\n})();\n    </script>\n  </body>\n</html>\n"
  );
}

/** A still cover: the hook, one phone in 3D, the status and the link. Snapshot it at 0.5 s. */
function cover(cut, W, H, p) {
  const tall = H > W;
  const theme = CUTS[cut].theme;
  const L = { persp: tall ? 2000 : 2200, end: tall ? END_TALL : END_WIDE };
  const longest = Math.max(...p.script.cover.head.map((h) => h.length));
  const head = tall ? { x: 80, y: 240, w: 940 } : { x: 110, y: 250, w: 1200 };
  head.size = Math.round(
    Math.min(tall ? 132 : 160, head.w / (longest * (tall ? 0.47 : 0.5)))
  );
  const place = (cx, cy, w, ry, rx, rz) =>
    `translate3d(${cx - PH.w / 2}px,${cy - PH.h / 2}px,0) rotateY(${ry}deg) rotateX(${rx}deg) rotate(${rz}deg) scale(${w / PH.w})`;
  const t = tall
    ? place(560, 1540, 640, -12, 8, -3)
    : place(1530, 545, 440, -18, 6, -3);
  const ink = theme === "ink";
  const screen =
    { tour: "today-top-", news: "today-top-", hook: "brief-end-" }[cut] +
    p.lang;
  return (
    '<!doctype html>\n<html lang="' +
    p.lang +
    '">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=' +
    W +
    ", height=" +
    H +
    '" />\n' +
    '    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js" integrity="sha384-sG0Hv1tP1lZCk9KQmrIbY/XNwi+OY84GQqhMscbnsoBFqAz8KNCil1kvfL3Hbbk2" crossorigin="anonymous"></script>\n    <style>\n' +
    FONTS +
    css(W, H, L, theme) +
    "      .phone { visibility: visible; opacity: 1; }\n" +
    "      .cover-head { position: absolute; left: " +
    head.x +
    "px; top: " +
    head.y +
    "px; width: " +
    head.w +
    'px; font-family: "EB Garamond Variable", serif; font-weight: 500; font-size: ' +
    head.size +
    "px; line-height: 1.14; letter-spacing: -0.02em; white-space: nowrap; color: " +
    (ink ? "#f7f7f5" : "#0a0a0a") +
    "; }\n" +
    "      .cover-head em { font-style: italic; position: relative; isolation: isolate; color: #0a0a0a; }\n" +
    "      .cover-head em::before { content: ''; position: absolute; left: -0.12em; right: -0.1em; top: 0.2em; bottom: 0; background: " +
    (theme === "sun" ? "#f7f7f5" : "#f5c518") +
    "; z-index: -1; }\n" +
    "      .cover-pill { position: absolute; left: " +
    head.x +
    "px; top: " +
    Math.round(head.y + head.size * 2.6 + 50) +
    "px; display: inline-flex; align-items: center; gap: 22px; padding: 16px 40px 16px 16px; border-radius: 999px; background: " +
    (ink ? "#f5c518" : "#0a0a0a") +
    "; color: " +
    (ink ? "#0a0a0a" : "#f5c518") +
    "; font-weight: 800; font-size: " +
    (tall ? 46 : 52) +
    "px; white-space: nowrap; }\n" +
    "      .cover-pill .logo { width: " +
    (tall ? 72 : 80) +
    "px; height: " +
    (tall ? 72 : 80) +
    "px; }\n" +
    "      .cover-pill .logo svg rect { fill: " +
    (ink ? "#0a0a0a" : "#f5c518") +
    "; } .cover-pill .logo svg path { fill: " +
    (ink ? "#f5c518" : "#0a0a0a") +
    "; }\n    </style>\n  </head>\n  <body>\n" +
    '    <div id="root" data-composition-id="main" data-start="0" data-duration="1" data-width="' +
    W +
    '" data-height="' +
    H +
    '">\n' +
    '      <div class="clip scene ' +
    theme +
    '" data-start="0" data-duration="1" data-track-index="1">\n        <div class="stage">' +
    phone("c-a", [screen])
      .replace(
        '<div class="phone" id="c-a">',
        `<div class="phone" id="c-a" style="transform:${t}">`
      )
      .replace(/<div class="ph-glare"[^>]*><\/div>/, "") +
    '</div>\n        <p class="cover-head">' +
    p.script.cover.head[0] +
    "<br><em>" +
    p.script.cover.head[1] +
    '</em></p>\n        <div class="cover-pill"><span class="logo">' +
    logoSvg +
    "</span>" +
    p.script.cover.pill +
    "</div>\n      </div>\n    </div>\n" +
    "    <script>window.__timelines = { main: gsap.timeline({ paused: true }) };</script>\n  </body>\n</html>\n"
  );
}

const pkg = (name) =>
  `${JSON.stringify({ name, private: true, type: "module", scripts: { check: "npx --yes hyperframes@0.8.181 check", render: "npx --yes hyperframes@0.8.181 render" } }, null, 2)}\n`;
const link = (dir, up) => {
  rmSync(join(dir, "assets"), { recursive: true, force: true });
  symlinkSync(`${up}/assets`, join(dir, "assets"));
};
buildDerived();
for (const cut of process.argv[2] ? [process.argv[2]] : Object.keys(CUTS)) {
  for (const lang of ["en", "vi"]) {
    const p = plan(cut, lang);
    buildBed(p);
    for (const [shape, W, H] of [
      ["16x9", 1920, 1080],
      ["9x16", 1080, 1920],
    ]) {
      const name = `${cut}-${lang}-${shape}`;
      const dir = join(ROOT, "cuts", name);
      mkdirSync(join(dir, "cover"), { recursive: true });
      writeFileSync(join(dir, "package.json"), pkg(`promo-ios-launch-${name}`));
      writeFileSync(join(dir, "hyperframes.json"), read("hyperframes.json"));
      writeFileSync(join(dir, "index.html"), html(cut, W, H, p));
      writeFileSync(join(dir, "cover/index.html"), cover(cut, W, H, p));
      link(dir, "../..");
      link(join(dir, "cover"), "../../..");
    }
  }
  console.log("built", cut, JSON.stringify(CUTS[cut].S));
}
