#!/usr/bin/env node
// Build the v0.1.36 release film in one language, both shapes, from film.json:
//   en: v0.1.36/ (16:9 master) and v0.1.36-9x16/      vi: v0.1.36-vi/ and v0.1.36-vi-9x16/
//
//   node v0.1.36/build.mjs [--lang en|vi]      (from videos/releases/; run capture.mjs first)
//
// Cut as a TV spot (aidr-video "Script and voice"): two shots of the home card and a close, one short voice
// line each by the house cast (videos/brand/voices.json, ElevenLabs, cached by text in the ignored
// assets/audio/voice/), burned-in captions, effects made here with ffmpeg (no stock whooshes), the
// News Theme bed ducked under the voice, one mix at -14 LUFS. Needs ffmpeg on PATH and
// $ELEVENLABS_API_KEY for lines not yet cached.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname);
const VIDEOS = resolve(ROOT, "../..");
const BRAND = join(VIDEOS, "brand");
const BGM = join(VIDEOS, "aidr-launch/assets/bgm/news-theme-source.mp3");
const TTS = join(VIDEOS, "releases/scripts/tts-elevenlabs.mjs");
const FPS = 30;

const langAt = process.argv.indexOf("--lang");
const lang = langAt > 0 ? process.argv[langAt + 1] : "en";
const base = JSON.parse(readFileSync(join(ROOT, "film.json"), "utf8"));
const merge = (a, b) => {
  if (Array.isArray(a) && Array.isArray(b))
    return a.every((x) => x && typeof x === "object" && !Array.isArray(x))
      ? a.map((x, i) => (i in b ? merge(x, b[i]) : x))
      : b;
  if (a && b && typeof a === "object" && typeof b === "object") {
    const out = { ...a };
    for (const [k, v] of Object.entries(b))
      out[k] = k in a ? merge(a[k], v) : v;
    return out;
  }
  return b === undefined ? a : b;
};
const { vi: _vi, ...english } = base;
if (lang !== "en" && !base[lang])
  throw new Error(`film.json has no "${lang}" block`);
const film = lang === "en" ? english : merge(english, base[lang]);
const n = film.scenes.length;
// Heights of the story, closed and open, and where its numbers box sits, in page px (capture.mjs).
const card = JSON.parse(readFileSync(join(ROOT, "data/card.json"), "utf8"))[
  lang
];
// With no key, lines that are not cached get silence and word times at the target pace, so the cut can
// be looked at with music and effects before it is voiced. A later run with the key re-times it.
const PACE = { en: 3.1, vi: 3.7 };
let silent = 0;
// The open story is shown down to its sources. The rest (Read the story, Show less, Hide) is this tall.
const OPEN_TAIL = 168;

const ff = (...args) =>
  execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { cwd: ROOT });
const round = (t) => Math.round(t * FPS) / FPS;
const r3 = (x) => Math.round(x * 1000) / 1000;
mkdirSync(join(ROOT, "assets/audio/voice"), { recursive: true });
cpSync(join(BRAND, "assets/fonts"), join(ROOT, "assets/fonts"), {
  recursive: true,
});

// Voice: one line per section. Hosts come from a shuffle seeded by the version, never the same
// voice twice in a row, and the closer differs from the opener.
const lines = [...film.scenes.map((s) => s.voice), film.close.voice];
// A line may set its own "speed" when its host reads slower or faster than the rest.
const speeds = [...film.scenes, film.close].map(
  (s) => s.speed ?? film.voice.speed
);
// "tempo" tightens a finished take with ffmpeg atempo (pitch kept) when a host draws a line out.
const tempos = [...film.scenes, film.close].map((s) => s.tempo ?? 1);
// "cut" [from, to] removes a pause from the take (seconds in the take, before tempo).
const cuts = [...film.scenes, film.close].map((s) => s.cut ?? null);
const cast = JSON.parse(readFileSync(join(BRAND, "voices.json"), "utf8"));
const pool = [...cast[lang]];
let seed = [...film.version].reduce(
  (h, c) => (h * 31 + c.charCodeAt(0)) >>> 0,
  7
);
const rand = () => {
  seed = (seed * 1103515245 + 12345) >>> 0;
  return seed / 2 ** 32;
};
for (let i = pool.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [pool[i], pool[j]] = [pool[j], pool[i]];
}
const hosts = lines.map((_, k) => pool[k % pool.length]);
const last = hosts.length - 1;
if (hosts[last].id === hosts[0].id)
  hosts[last] = pool.find(
    (h) => h.id !== hosts[0].id && h.id !== hosts[last - 1].id
  );
const settings = JSON.stringify({ ...cast.settings, ...film.voice.settings });
const voices = lines.map((text, k) => {
  const host = hosts[k];
  const key = createHash("sha1")
    .update(`elevenlabs|${host.id}|${speeds[k]}|${settings}|${text}`)
    .digest("hex")
    .slice(0, 12);
  const wav = join(ROOT, "assets/audio/voice", `${key}.wav`);
  const words = wav.replace(/\.wav$/, ".words.json");
  if (!existsSync(wav) && !process.env.ELEVENLABS_API_KEY) {
    silent += 1;
    const said = text.split(" ").map((t, i) => ({
      id: `w${i}`,
      text: t,
      start: i / PACE[lang],
      end: (i + 0.85) / PACE[lang],
    }));
    const quiet = join(ROOT, "assets/audio/voice", `silent-${key}.wav`);
    ff(
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=mono",
      "-t",
      String(said.at(-1).end),
      quiet
    );
    return { host: "(no voice)", text, wav: quiet, words: said };
  }
  if (!existsSync(wav))
    execFileSync(
      process.execPath,
      [
        TTS,
        host.id,
        text,
        "-o",
        wav,
        "--words",
        words,
        "--speed",
        String(speeds[k]),
        "--settings",
        settings,
      ],
      { stdio: "inherit" }
    );
  let take = wav;
  let said = JSON.parse(readFileSync(words, "utf8"));
  const cut = cuts[k];
  if (cut) {
    const [a, b] = cut;
    take = wav.replace(/\.wav$/, `-c${a}-${b}.wav`);
    ff(
      "-i",
      wav,
      "-af",
      `aselect='not(between(t,${a},${b}))',asetpts=N/SR/TB`,
      take
    );
    const shift = (t) => (t >= b ? t - (b - a) : t);
    said = said.map((w) => ({
      ...w,
      start: shift(w.start),
      end: shift(w.end),
    }));
  }
  const tempo = tempos[k];
  if (tempo === 1) return { host: host.name, text, wav: take, words: said };
  const fast = take.replace(/\.wav$/, `-t${tempo}.wav`);
  ff("-i", take, "-af", `atempo=${tempo}`, fast);
  return {
    host: host.name,
    text,
    wav: fast,
    words: said.map((w) => ({
      ...w,
      start: w.start / tempo,
      end: w.end / tempo,
    })),
  };
});

// Sections: as long as the line needs (lead + line + tail), rounded up to the half-beat of the
// 120 BPM bed, so a shot never outlasts its line by more than about 0.35 s. The first line starts
// at once: the hook is the picture and the voice together.
const kinds = [...film.scenes.map((s) => s.move), "close"];
const LEAD = { grow: 0.25, open: 0.25, close: 0.2 };
const MIN = { grow: 2.25, open: 2.75, close: 3 };
const TAIL = 0.1;
const beat = (t) => Math.ceil(t * 4 - 1e-6) / 4;
let clock = 0;
const sections = kinds.map((kind, k) => {
  const lead = k === 0 ? 0.15 : LEAD[kind];
  const dur = beat(
    Math.max(MIN[kind], lead + voices[k].words.at(-1).end + TAIL)
  );
  const sec = { kind, start: clock, dur, voiceAt: clock + lead };
  clock += dur;
  return sec;
});
const TOTAL = clock;
const fold = (s) =>
  s
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.,!?]/g, "");
writeFileSync(
  join(ROOT, `assets/audio/vo-${lang}.json`),
  `${JSON.stringify(
    voices.map((v, k) => ({
      section: k,
      kind: kinds[k],
      host: v.host,
      text: v.text,
      start: r3(sections[k].voiceAt),
      words: v.words,
    })),
    null,
    1
  )}\n`
);

// Choreography times, shared by the timeline and the effects so each sound sits on its hit. The line
// lands right after the cut, so the frame never waits empty; the card moves on a word of its line.
const ev = sections.map((sec, k) => {
  const e = {
    start: sec.start,
    dur: sec.dur,
    line: k < n ? sec.start : round(sec.start + 0.5),
  };
  e.marker = round(e.line + 0.55);
  if (k < n) {
    const { moveOn } = film.scenes[k];
    const word = voices[k].words.find((w) => fold(w.text) === fold(moveOn));
    if (!word)
      throw new Error(`scene ${k}: moveOn "${moveOn}" is not in its line`);
    e.move = round(sec.voiceAt + word.start - 0.1);
    // One thing moves at a time: when the story opens, its marker waits for the card to settle.
    if (sec.kind === "open") e.marker = round(e.move + 0.6);
  }
  return e;
});

// Effects, made here for this film: a wooden knock on every cut, a page slide that peaks with each
// card move, a pencil tick on each marker, and a rolled mallet chord on the logo. peak is the loudest
// point in s.
const SFX = {
  thump: {
    d: 0.5,
    peak: 0.012,
    expr: "(0.8*sin(2*PI*(66+50*exp(-45*t))*t)*exp(-12*t)+0.3*sin(2*PI*410*t)*exp(-55*t)+0.1*(random(0)*2-1)*exp(-220*t))*min(1,t/0.003)",
  },
  swish: {
    d: 0.42,
    peak: 0.156,
    expr: "(random(0)*2-1)*pow(sin(PI*pow(t/0.42,0.7)),3)*(0.75+0.25*sin(2*PI*38*t))",
    af: "highpass=f=1800,lowpass=f=9000,volume=1.6",
  },
  tick: {
    d: 0.08,
    peak: 0.004,
    expr: "(0.4*sin(2*PI*1450*t)+0.25*sin(2*PI*3100*t))*exp(-110*t)*min(1,t/0.002)+0.3*(random(0)*2-1)*exp(-180*t)",
  },
  sting: {
    d: 1.8,
    peak: 0.02,
    expr: "(0.7*sin(2*PI*(49+60*exp(-30*t))*t)*exp(-7*t)+0.3*sin(2*PI*293.66*t)*exp(-4*t)+0.28*sin(2*PI*392*max(0,t-0.05))*exp(-4*max(0,t-0.05))+0.26*sin(2*PI*587.33*max(0,t-0.1))*exp(-4*max(0,t-0.1))+0.2*sin(2*PI*987.77*max(0,t-0.15))*exp(-5*max(0,t-0.15)))*min(1,t/0.004)",
  },
};
for (const [name, s] of Object.entries(SFX))
  ff(
    "-f",
    "lavfi",
    "-i",
    `aevalsrc='${s.expr}':s=48000:d=${s.d}`,
    ...(s.af ? ["-af", s.af] : []),
    "-ac",
    "2",
    `assets/audio/${name}.wav`
  );
const hits = [["thump", 0.02, 0.45]];
ev.forEach((e, k) => {
  if (k > 0) hits.push(["thump", e.start, 0.55]);
  // The parking ease is fastest in its first frames, so a swish peaks just after the move starts.
  if (k < n) {
    hits.push(["swish", e.move + 0.033, 0.3]);
    if (kinds[k] === "open") hits.push(["tick", e.move, 0.4]);
  } else hits.push(["sting", e.start + 0.03, 0.6]);
  hits.push(["tick", e.marker, 0.3]);
});

// Mix: voice, the News Theme bed (from 32 s in: on the phrase grid, and no drum fill under the cuts) carved under the voice
// with a sidechain compressor, the effects on top, normalised to -14 LUFS.
ff(
  "-ss",
  "32",
  "-t",
  String(TOTAL),
  "-i",
  BGM,
  "-af",
  `afade=t=in:d=0.2,afade=t=out:st=${TOTAL - 1.5}:d=1.5`,
  "assets/audio/score.mp3"
);
// Hosts record at different levels, so each take is brought to the same loudness before the mix.
const VOICE_LUFS = -17;
const gain = (wav) => {
  const log = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-i", wav, "-af", "ebur128", "-f", "null", "-"],
    { encoding: "utf8" }
  ).stderr;
  const lufs = Number(log.match(/I:\s+(-?[\d.]+) LUFS\s+Threshold/)?.[1]);
  return lufs > -60 ? r3(VOICE_LUFS - lufs) : 0;
};
const inputs = [];
const filters = [];
voices.forEach((v, k) => {
  inputs.push("-i", v.wav);
  filters.push(
    `[${k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${gain(v.wav)}dB,adelay=${Math.round(sections[k].voiceAt * 1000)}:all=1[v${k}]`
  );
});
const nv = voices.length;
filters.push(
  `${voices.map((_, k) => `[v${k}]`).join("")}amix=inputs=${nv}:normalize=0,apad=whole_dur=${TOTAL}[voice]`
);
inputs.push("-i", "assets/audio/score.mp3");
filters.push(
  `[${nv}:a]aresample=48000,aformat=channel_layouts=stereo,volume=0.22[bgm]`
);
filters.push("[voice]asplit=2[vmix][vkey]");
filters.push(
  "[bgm][vkey]sidechaincompress=threshold=0.02:ratio=6:attack=15:release=350[duck]"
);
hits.forEach(([name, at, vol], k) => {
  inputs.push("-i", `assets/audio/${name}.wav`);
  const ms = Math.max(0, Math.round((at - SFX[name].peak) * 1000));
  filters.push(
    `[${nv + 1 + k}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${vol},adelay=${ms}:all=1[x${k}]`
  );
});
filters.push(
  `${hits.map((_, k) => `[x${k}]`).join("")}amix=inputs=${hits.length}:normalize=0[sfx]`
);
filters.push(
  `[vmix][duck][sfx]amix=inputs=3:normalize=0,atrim=0:${TOTAL},loudnorm=I=-14:TP=-1.5:LRA=11[out]`
);
ff(
  ...inputs,
  "-filter_complex",
  filters.join(";"),
  "-map",
  "[out]",
  "-ar",
  "48000",
  `assets/audio/mix-${lang}.wav`
);
writeFileSync(
  join(ROOT, `assets/audio/cues-${lang}.json`),
  `${JSON.stringify(
    hits.map(([name, at]) => ({ name, at: r3(at) })),
    null,
    1
  )}\n`
);

// Captions: each line split at its sentence or clause marks, shown while it is spoken.
const REPLACE = [...(film.captionReplace ?? []), ["AI DR", "AI;DR"]];
const caps = [];
voices.forEach((v, k) => {
  const words = v.words.map((w) => ({
    text: w.text,
    s: sections[k].voiceAt + w.start,
    e: sections[k].voiceAt + w.end,
  }));
  for (const [spoken, shown] of REPLACE) {
    const parts = spoken.toLowerCase().split(" ");
    for (let i = 0; i + parts.length <= words.length; i++) {
      const slice = words.slice(i, i + parts.length);
      if (slice.every((w, j) => fold(w.text) === parts[j])) {
        const tail = slice.at(-1).text.match(/[.,!?:]+$/)?.[0] ?? "";
        words.splice(i, parts.length, {
          text: shown + tail,
          s: slice[0].s,
          e: slice.at(-1).e,
        });
      }
    }
  }
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?]$/.test(w.text) || (/,$/.test(w.text) && cur.length >= 3)) {
      caps.push({ section: k, words: cur });
      cur = [];
    }
  }
  if (cur.length) caps.push({ section: k, words: cur });
});
for (const c of caps) c.start = c.words[0].s;
caps.forEach((c, i) => {
  const next = caps[i + 1];
  const sec = sections[c.section];
  c.end = Math.min(
    c.words.at(-1).e + 0.45,
    next ? next.start : Infinity,
    sec.start + sec.dur - 0.05
  );
});
const srt = (t) => {
  const ms = Math.round(t * 1000);
  const p = (x, w = 2) => String(x).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
writeFileSync(
  join(ROOT, `captions-${lang}.srt`),
  caps
    .map(
      (c, i) =>
        `${i + 1}\n${srt(c.start)} --> ${srt(c.end)}\n${c.words.map((w) => w.text).join(" ")}\n`
    )
    .join("\n")
);

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const marked = (text, mark) => {
  const at = mark ? text.indexOf(mark) : -1;
  if (at < 0) return esc(text);
  return `${esc(text.slice(0, at))}<span class="mk">${esc(mark)}<i class="hl"></i></span>${esc(text.slice(at + mark.length))}`;
};
const fontFaces = readFileSync(join(BRAND, "frame.md"), "utf8")
  .split("\n")
  .filter((l) => l.startsWith("@font-face"))
  .join("\n");
const tile = readFileSync(join(BRAND, "assets/logo.svg"), "utf8")
  .replace(/<!--.*?-->\s*/s, "")
  .replace(/width="160" height="160" /, "")
  .replace(/role="img" aria-label="AI;DR"/, 'class="tile" aria-hidden="true"');
const timeline = readFileSync(join(ROOT, "timeline.js"), "utf8");
const SHOT_W = 402;

// 9:16 keeps text inside the TikTok / Reels safe zone (x 60–960, y 200–1580) and is laid out
// again, not cropped: the line above, the card below.
const suffix = lang === "en" ? "" : `-${lang}`;
const FORMATS = {
  "16x9": {
    dir: `${ROOT}${suffix}`,
    W: 1920,
    H: 1080,
    field: [900, 0],
    card: { left: 965, width: 890, mid: 540 },
    open: { scale: 0.73, mid: 540 },
    tilt: 1.6,
  },
  "9x16": {
    dir: `${ROOT}${suffix}-9x16`,
    W: 1080,
    H: 1920,
    field: [0, 620],
    card: { left: 80, width: 920, mid: 1200 },
    open: { scale: 1, mid: 1105, fromFacts: true },
    tilt: 1.2,
  },
};

const STYLE = (F, tall) => {
  const px = F.card.width / SHOT_W;
  return `
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: ${F.W}px; height: ${F.H}px; overflow: hidden; background: #f7f7f5; }
      #root { position: relative; width: 100%; height: 100%; overflow: hidden; background: #f7f7f5;
        font-family: "Source Sans 3 Variable", sans-serif; color: #0a0a0a; -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }
      .scene { position: absolute; inset: 0; overflow: hidden; background: #f7f7f5; }
      .push { position: absolute; inset: 0; transform-origin: ${tall ? "50% 70%" : "70% 50%"}; }
      .field { position: absolute; left: ${F.field[0]}px; top: ${F.field[1]}px; right: 0; bottom: 0; }
      .yellow .field { background: #f5c518; }
      .ink .field { background: #0a0a0a; }
      .chrome { position: absolute; left: ${tall ? 80 : 120}px; top: ${tall ? 210 : 64}px; font-size: ${tall ? 19 : 17}px; font-weight: 600;
        letter-spacing: 0.2em; text-transform: uppercase; color: rgba(10,10,10,0.6); }
      .txt { position: absolute; left: ${tall ? 80 : 120}px; top: ${tall ? 280 : 390}px; width: ${tall ? 920 : 740}px; }
      .kicker { font-size: ${tall ? 24 : 21}px; font-weight: 600; letter-spacing: 0.2em; text-transform: uppercase; color: #b45309; }
      .line { margin-top: ${tall ? 18 : 22}px; font-family: "EB Garamond Variable", serif; font-weight: 500; font-size: ${tall ? 100 : 120}px;
        line-height: 1.02; letter-spacing: -0.015em; isolation: isolate; text-wrap: balance; }
      .mk { position: relative; white-space: nowrap; }
      .hl { position: absolute; left: -0.06em; right: -0.06em; bottom: 0.08em; height: 0.38em; z-index: -1; background: #f5c518; transform-origin: 0% 50%; }
      .card { position: absolute; left: ${F.card.left}px; top: 0; width: ${F.card.width}px; height: ${card.open.height * px}px; background: #fff; transform-origin: 50% 0; }
      .card img { position: absolute; left: 0; top: 0; width: 100%; }
      .c-wrap { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
      .tile { display: block; width: ${tall ? 200 : 180}px; height: ${tall ? 200 : 180}px; }
      .c-kicker { margin-top: 48px; font-family: "EB Garamond Variable", serif; font-weight: 500; font-size: ${tall ? 76 : 72}px; line-height: 1.05; }
      .c-url { position: relative; isolation: isolate; margin-top: 26px; font-size: ${tall ? 70 : 72}px; font-weight: 600; letter-spacing: 0.005em; }
      .c-url .hl { height: 0.36em; bottom: 0.06em; }
      .c-meta { margin-top: 34px; font-size: ${tall ? 24 : 21}px; letter-spacing: 0.16em; text-transform: uppercase; color: rgba(10,10,10,0.6); }
      .cap { position: absolute; inset: 0; z-index: 15; transform-origin: ${tall ? "50% 70%" : "70% 50%"}; }
      .cap .cl { position: absolute; left: ${tall ? 80 : 120}px; width: ${tall ? 920 : 740}px; top: ${tall ? 500 : 880}px; text-align: left;
        font-weight: 600; font-size: ${tall ? 46 : 44}px; line-height: 1.25; color: rgba(10,10,10,0.78); opacity: 0; }
      #cover { display: none; position: absolute; inset: 0; z-index: 20; background: #f7f7f5; ${tall ? "bottom: 1300px;" : "right: 1020px;"} }
      #cover .line { font-size: ${tall ? 112 : 124}px; }
`;
};

for (const [fmt, F] of Object.entries(FORMATS)) {
  const tall = fmt === "9x16";
  mkdirSync(F.dir, { recursive: true });
  if (F.dir !== ROOT) {
    for (const sub of ["capture", "assets/fonts", "assets/audio"])
      cpSync(join(ROOT, sub), join(F.dir, sub), { recursive: true });
    cpSync(join(ROOT, "hyperframes.json"), join(F.dir, "hyperframes.json"));
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    pkg.name = `aidr-release-v${film.version}${suffix}${tall ? "-9x16" : ""}`;
    writeFileSync(
      join(F.dir, "package.json"),
      `${JSON.stringify(pkg, null, 2)}\n`
    );
  }
  const img = (shot) => `capture/${shot}-${lang}.png`;
  const chrome = `<div class="chrome">AI;DR v${esc(film.version)}</div>`;
  const scenesHtml = film.scenes
    .map((s, k) => {
      const e = ev[k];
      return `
      <section id="s${k}" class="clip scene ${s.ground}" data-start="${r3(e.start)}" data-duration="${r3(e.dur)}" data-track-index="1">
        <div class="push" id="push${k}">
          <div class="field"></div>
          ${chrome}
          <div class="txt" id="txt${k}"><div class="line" id="line${k}">${marked(s.line, s.mark)}</div></div>
          <div class="card" id="card${k}"><img src="${img("open")}" alt="" /><img id="was${k}" src="${img("card")}" alt="" /></div>
        </div>
      </section>`;
    })
    .join("");
  const c = ev[n];
  const closeHtml = `
      <section id="s${n}" class="clip scene" data-start="${r3(c.start)}" data-duration="${r3(c.dur)}" data-track-index="1">
        <div class="push" id="push${n}"><div class="c-wrap">
          <div id="c-tile">${tile}</div>
          <div class="c-kicker" id="c-kicker">${esc(film.close.kicker)}</div>
          <div class="c-url" id="c-url">${esc(film.close.url)}<i class="hl"></i></div>
          <div class="c-meta" id="c-meta">${esc(film.close.meta)}</div>
        </div></div>
      </section>`;
  const capHtml = caps
    .filter((cp) => cp.section < n) // the close shows its address; its words stay in the SRT
    .map(
      (cp, i) =>
        `<div id="cap-${i}" class="clip cap" data-section="${cp.section}" data-start="${r3(cp.start)}" data-duration="${r3(cp.end - cp.start)}" data-track-index="6"><div class="cl">${cp.words.map((w) => `<span class="w">${esc(w.text)}</span>`).join(" ")}</div></div>`
    )
    .join("\n      ");
  const coverHtml = `<div id="cover"><div class="txt"><div class="kicker">AI;DR v${esc(film.version)}</div><div class="line">${marked(film.cover.hook, film.cover.mark)}</div></div></div>`;
  const CFG = {
    W: F.W,
    H: F.H,
    tall,
    TOTAL,
    n,
    ev,
    kinds,
    mid: F.card.mid,
    px: F.card.width / SHOT_W,
    card: {
      facts: card.closed.facts,
      closed: card.closed.height,
      open: card.open.height,
      shown: card.open.height - OPEN_TAIL,
    },
    openTo: F.open,
    tilt: F.tilt,
  };
  writeFileSync(
    join(F.dir, "index.html"),
    `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${F.W}, height=${F.H}" />
    <title>AI;DR v${film.version} release film (${lang}, ${fmt})</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
${fontFaces}
${STYLE(F, tall)}
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="${F.W}" data-height="${F.H}" data-fps="${FPS}" data-cover-at="${r3(ev[0].move + 1)}">
      ${scenesHtml}
      ${closeHtml}
      ${capHtml}
      ${coverHtml}
      <audio id="a-mix" src="assets/audio/mix-${lang}.wav" data-start="0" data-duration="${TOTAL}" data-track-index="10" data-volume="1"></audio>
    </div>
    <script>
      const CFG = ${JSON.stringify(CFG)};
${timeline}
    </script>
  </body>
</html>
`
  );
}
console.log(`${lang}: ${TOTAL}s`);
if (silent)
  console.warn(
    `  NOT VOICED: ${silent} of ${voices.length} lines are silent (ELEVENLABS_API_KEY is not set)`
  );
voices.forEach((v, k) => {
  const span = v.words.at(-1).end - v.words[0].start;
  console.log(
    `  ${k} ${v.host.padEnd(10)} ${(v.words.length / span).toFixed(2)} w/s  ${sections[k].start}-${sections[k].start + sections[k].dur}  ${v.text}`
  );
});
