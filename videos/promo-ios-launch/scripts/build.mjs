#!/usr/bin/env node
// Build every cut of the iPhone launch film from one time sheet:
//   index.html           en 16:9 (1920x1080)      9x16/index.html      en 9:16 (1080x1920)
//   vi/index.html        vi 16:9                   vi-9x16/index.html   vi 9:16
// plus a cover still next to each (cover/index.html) and the music beds (assets/bgm/, ignored).
// Each cut folder other than the root gets a copy of assets/ (ignored).
//
// Inputs: data/script.json, data/script.vi.json, assets/voice/<lang>/*.wav + *.words.json (scripts/voice.mjs),
// assets/shots/ (scripts/shots.py), assets/music/track.mp3 + assets/sfx/*.mp3 (scripts/sound.mjs).
// Needs ffmpeg and ffprobe on PATH.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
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
const TOTAL = 27;
const round = (t) => Math.round(t * FPS) / FPS;
// The track is 120 BPM with its first beat 0.04 s in (scripts/beats.mjs). Cuts sit on bars (2 s) or beats (0.5 s).
const MUSIC_IN = 0.04;
// Scene starts.
const S = {
  noise: 0,
  calm: 2,
  edition: 4,
  story: 7,
  close: 8,
  match: 9,
  wall: 10,
  caught: 11,
  punch: 13.5,
  langs: 15,
  swap: 17,
  flash: 19,
  end: 21,
};
// Where each voice line starts. Line 1 is cut in two at its pause so "You can." lands after the cut at 2.0.
const VOICE_AT = {
  l1a: 0.15,
  l1b: 2.12,
  l2: 4.15,
  l3: 11.07,
  l4: 15.15,
  l5: 21.45,
};
// The screens the montage and the wall show. Settings and Notifications stay out: they are pages of small print.
// Seconds from a move's start to the frame where the picture changes most, measured on the render.
const MOVE = {
  page: 0.033,
  story: 0.1,
  close: 0.033,
  wall: 0.033,
  langs: 0.033,
  swap: 0.233,
};
const SCREENS = [
  "02-today",
  "03-story",
  "04-share",
  "05-weeks",
  "06-calendar",
  "01-feed",
  "09-caughtup",
];
// The phone's own box, in CSS px before any transform.
const PH = { w: 720, h: 1564, bezel: 20, depth: 72, layers: 24 };

function plan(lang) {
  const script = json(
    lang === "vi" ? "data/script.vi.json" : "data/script.json"
  );
  const dir = `assets/voice/${lang}`;
  const words = Object.fromEntries(
    script.lines.map((l) => [l.id, json(`${dir}/${l.id}.words.json`)])
  );
  const length = Object.fromEntries(
    script.lines.map((l) => [l.id, probe(`${dir}/${l.id}.wav`)])
  );
  const line = (id) => script.lines.find((l) => l.id === id);

  // Cut line 1 at the middle of its pause.
  const split = line("l1").blocks[0].rows.reduce((a, b) => a + b, 0);
  const cut = (words.l1[split - 1].end + words.l1[split].start) / 2;
  mkdirSync(join(ROOT, "assets/bgm"), { recursive: true });
  const part = (name, args) => {
    const out = `assets/bgm/${name}-${lang}.wav`;
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-i",
      join(ROOT, dir, "l1.wav"),
      ...args,
      join(ROOT, out),
    ]);
    return out;
  };
  const clips = [
    {
      id: "l1a",
      src: part("l1a", [
        "-t",
        cut.toFixed(3),
        "-af",
        `afade=t=out:st=${(cut - 0.03).toFixed(3)}:d=0.03`,
      ]),
      at: VOICE_AT.l1a,
      len: cut,
    },
    // The second half of the take falls about 5 dB; lift it so the payoff is as loud as the setup.
    {
      id: "l1b",
      src: part("l1b", [
        "-ss",
        cut.toFixed(3),
        "-af",
        "volume=4.5dB,alimiter=limit=0.84:level=false",
      ]),
      at: VOICE_AT.l1b,
      len: length.l1 - cut,
    },
    ...["l2", "l3", "l4", "l5"].map((id) => ({
      id,
      src: `${dir}/${id}.wav`,
      at: VOICE_AT[id],
      len: length[id],
    })),
  ];
  const wordAt = (id, i) =>
    round(
      id !== "l1"
        ? VOICE_AT[id] + words[id][i].start
        : i < split
          ? VOICE_AT.l1a + words.l1[i].start
          : VOICE_AT.l1b + words.l1[i].start - cut
    );

  // Kinetic type: every caption word is on screen, landing with its spoken word. These are the burned-in captions.
  const blocks = {};
  for (const l of script.lines) {
    if (!l.blocks) continue;
    const caption = l.text.split(/\s+/);
    if (caption.length !== words[l.id].length)
      throw new Error(`${lang} ${l.id}: caption and voice word counts differ`);
    let n = 0;
    l.blocks.forEach((b, bi) => {
      const rows = b.rows.map((count) =>
        Array.from({ length: count }, () => {
          const i = n++;
          return {
            i,
            text: caption[i],
            at: wordAt(l.id, i),
            em: l.em?.includes(i) ?? false,
            mark: l.mark?.includes(i) ?? false,
          };
        })
      );
      blocks[`${l.id}-${bi}`] = rows;
    });
  }
  const cues = (id) =>
    (line(id).cues ?? []).map((c) => ({
      at: wordAt(id, c.word),
      screen: c.screen,
    }));
  const slash = wordAt(
    "l5",
    words.l5.findIndex((w) => w.text.toLowerCase().startsWith(script.slash))
  );
  return {
    lang,
    script,
    clips,
    blocks,
    cues: { l2: cues("l2"), l3: cues("l3") },
    slash,
  };
}

// [sfx file, visual hit time, volume, align]. Every hit has a visual event on that frame (STORYBOARD.md). An effect's
// loudest 10 ms sits on the hit; "onset" starts the file on the hit instead (the sub drop has no sharp peak).
// A move's offset from its cut is where the frame-to-frame change peaks in the render (scripts/hits.mjs prints it).
const CUTS = [
  S.calm,
  S.edition,
  S.close,
  S.match,
  S.wall,
  S.caught,
  S.punch,
  S.langs,
  S.flash,
  S.end,
];
const hitsFor = (p) => [
  ["riser", S.calm + 0.04, 0.3],
  ["thud", S.calm, 0.7],
  ["thudb", S.edition, 0.7],
  ...p.cues.l2.map((c) => ["swipe", c.at + MOVE.page, 0.6]),
  ["swipe", S.story + MOVE.story, 0.6],
  ["thud", S.close, 0.65],
  ["whoosh", S.close + MOVE.close, 0.35],
  ["thudb", S.match, 0.65],
  ["thud", S.wall, 0.5],
  ["whoosh2", S.wall + MOVE.wall, 0.6],
  ["thudb", S.caught, 0.7],
  ...p.cues.l3.map((c) => ["swipe", c.at + MOVE.page, 0.6]),
  ["thud", S.punch, 0.5],
  ["thudb", S.langs, 0.65],
  ["whoosh", S.langs + MOVE.langs, 0.4],
  ["swipe", S.swap + MOVE.swap, 0.6],
  ["thud", S.flash, 0.55],
  ...Array.from({ length: SCREENS.length - 1 }, (_, i) => [
    "tap",
    S.flash + 0.25 * (i + 1),
    0.9,
  ]),
  ["riser", S.end + 0.04, 0.45],
  ["drop", S.end, 0.5, "onset"],
  ["sting", S.end, 0.35],
  ["tap", p.slash, 0.9],
];

/** Seconds from a file's start to its loudest 10 ms, so a sound's peak can sit on its visual hit. */
const peaks = {};
function peakOf(file) {
  if (peaks[file]) return peaks[file];
  const SR = 22050;
  const HOP = SR / 100;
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
  let best = 0;
  let at = 0;
  for (let i = 0; i < a.length; i += HOP) {
    let m = 0;
    for (let j = i; j < Math.min(i + HOP, a.length); j++)
      m = Math.max(m, Math.abs(a[j]));
    if (m > best) [best, at] = [m, i / SR];
  }
  // An effect that peaks under -12 dBFS is as good as missing from the mix: fail the build, do not ship a silent cut.
  if (best < 32768 * 10 ** (-12 / 20))
    throw new Error(
      `${file} peaks at ${(20 * Math.log10(best / 32768)).toFixed(1)} dBFS; regenerate or normalize it (scripts/sound.mjs)`
    );
  peaks[file] = { peak: at, duration: probe(file) };
  return peaks[file];
}

function audioTags(p) {
  const tags = p.clips.map(
    (c) =>
      `<audio id="vo-${c.id}" src="${c.src}" data-start="${c.at}" data-duration="${c.len.toFixed(2)}" data-track-index="30" data-volume="1"></audio>`
  );
  tags.push(
    `<audio id="bgm" src="assets/bgm/bed-${p.lang}.mp3" data-start="0" data-duration="${TOTAL}" data-track-index="31" data-volume="1"></audio>`
  );
  hitsFor(p).forEach(([name, hit, volume, align], i) => {
    // The drop is a second of sub; trimmed to its attack and faded out before the voice comes in (assets/bgm/drop.mp3).
    const file = ["drop", "thudb", "tap"].includes(name)
      ? `assets/bgm/${name}.mp3`
      : `assets/sfx/${name}.mp3`;
    const { peak, duration } = peakOf(file);
    const start = Math.max(0, round(align === "onset" ? hit : hit - peak));
    tags.push(
      '<audio id="sfx-' +
        i +
        '" src="' +
        file +
        '" data-start="' +
        start.toFixed(3) +
        '" data-duration="' +
        Math.min(duration, TOTAL - start).toFixed(2) +
        '" data-track-index="' +
        (40 + i) +
        '" data-volume="' +
        volume +
        '"></audio>'
    );
  });
  return tags.join("\n      ");
}

/** The bed. The first four bars, then the track again from bar 3, so the groove is still full under the end card.
 * Low-passed under the noise shot, thinned (high-passed at 150 Hz) under the flash montage so the end card lands
 * as the drop, ducked about 11 dB under each voice line, dipped on each cut, faded over the last 1.2 s. */
/** Derived effects: the drop cut to its attack; a second cut hit (the first one pitched down three semitones over
 * the sub thud), so alternate cuts do not sound the same and each still has a transient above the bed's kick; and a
 * 60 ms tap cut from the head of the tick, which on its own is half a second of texture and smears at eight a bar. */
function buildDrop() {
  mkdirSync(join(ROOT, "assets/bgm"), { recursive: true });
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    join(ROOT, "assets/sfx/thud.mp3"),
    "-i",
    join(ROOT, "assets/sfx/thud2.mp3"),
    "-filter_complex",
    "[0:a]asetrate=44100*0.84,aresample=44100,volume=0.9[a];[1:a]volume=0.6[b];[a][b]amix=inputs=2:normalize=0:duration=longest,alimiter=limit=0.9:level=false",
    join(ROOT, "assets/bgm/thudb.mp3"),
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    join(ROOT, "assets/sfx/tick.mp3"),
    "-af",
    "silenceremove=start_periods=1:start_threshold=-35dB,atrim=0:0.06,afade=t=out:st=0.02:d=0.04,highpass=f=700,volume=6dB,alimiter=limit=0.9:level=false",
    join(ROOT, "assets/bgm/tap.mp3"),
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    join(ROOT, "assets/sfx/drop.mp3"),
    "-af",
    "silenceremove=start_periods=1:start_threshold=-30dB,atrim=0:0.5,afade=t=out:st=0.15:d=0.35",
    join(ROOT, "assets/bgm/drop.mp3"),
  ]);
}

function buildBed(p) {
  const out = join(ROOT, `assets/bgm/bed-${p.lang}.mp3`);
  const duck = p.clips
    .map(
      (c) =>
        `clip((t-${(c.at - 0.08).toFixed(2)})/0.1,0,1)*clip((${(c.at + c.len).toFixed(2)}-t)/0.25,0,1)`
    )
    .join("+");
  // The bed steps back about 5 dB for 150 ms on each cut, so the cut's hit is heard over the bed's own kick.
  const dip = CUTS.map(
    (c) => `between(t,${(c - 0.02).toFixed(2)},${(c + 0.13).toFixed(2)})`
  ).join("+");
  const seg = (label, a, b, fx) =>
    `[${label}]atrim=${a}:${b},asetpts=PTS-STARTPTS${fx ? `,${fx}` : ""}[${label}o]`;
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-i",
    join(ROOT, "assets/music/track.mp3"),
    "-filter_complex",
    "[0:a]atrim=" +
      MUSIC_IN +
      ":" +
      (MUSIC_IN + 8) +
      ",asetpts=PTS-STARTPTS[p1];[0:a]atrim=" +
      (MUSIC_IN + 4) +
      ":" +
      (MUSIC_IN + 23) +
      ",asetpts=PTS-STARTPTS[p2];" +
      "[p1][p2]concat=n=2:v=0:a=1,asplit=4[a][b][c][d];" +
      seg("a", 0, S.calm, "lowpass=f=480,volume=1.5") +
      ";" +
      seg("b", S.calm, S.flash) +
      ";" +
      seg("c", S.flash, S.end, "highpass=f=150,volume=1.3") +
      ";" +
      seg("d", S.end, TOTAL, "volume=1.2") +
      ";" +
      "[ao][bo][co][do]concat=n=4:v=0:a=1,volume='(0.5-0.37*min(1," +
      duck +
      "))*(1-0.45*min(1," +
      dip +
      "))':eval=frame,afade=t=out:st=" +
      (TOTAL - 1.2) +
      ":d=1.2[out]",
    "-map",
    "[out]",
    "-ar",
    "48000",
    "-b:a",
    "256k",
    out,
  ]);
}

function layout(W, H) {
  return H > W
    ? {
        tall: true,
        persp: 2000,
        streams: { cols: 3, w: 400, gap: 40, rot: -10 },
        noise: { x: 90, y: 250, w: 860, base: 180, align: "center" },
        calm: {
          type: { x: 90, y: 250, w: 860, base: 270, align: "center" },
          phone: { cx: 540, cy: 1290, w: 600 },
        },
        edition: {
          type: { x: 90, y: 240, w: 860, base: 150, align: "left" },
          phone: { cx: 560, cy: 1470, w: 640 },
        },
        close: { w: 1000, focus: 0.37, foot: 7 },
        share: { w: 1337, dx: 25, focus: 0.28 },
        wall: {
          tile: 300,
          cols: 4,
          rows: 4,
          hot: 5,
          rx: 50,
          rz: -24,
          scale: 1.05,
        },
        caught: {
          type: { x: 90, y: 240, w: 860, base: 150, align: "left" },
          phone: { cx: 560, cy: 1470, w: 640 },
          punch: { cx: 540, w: 900, focus: 0.3, at: 1470 },
        },
        langs: {
          a: { x: 90, y: 260, w: 740, base: 150, align: "left" },
          b: { x: 90, y: 420, w: 740, base: 150, align: "left" },
          semi: { x: 930, y: 190, size: 280 },
          phones: [
            { cx: 290, cy: 1500, w: 500, ry: 14, rz: -3 },
            { cx: 790, cy: 1580, w: 500, ry: -14, rz: 3 },
          ],
        },
        flash: { cx: 540, cy: 960, w: 700 },
        end: {
          logo: 170,
          logoY: 300,
          url: 124,
          sub: 60,
          x: 540,
          align: "center",
          phone: { cx: 540, cy: 1580, w: 560, ry: -10, rx: 14, rz: -3 },
        },
      }
    : {
        tall: false,
        persp: 2200,
        streams: { cols: 5, w: 400, gap: 44, rot: -10 },
        noise: { x: 150, y: 330, w: 900, base: 200, align: "left" },
        calm: {
          type: { x: 150, y: 390, w: 900, base: 300, align: "left" },
          phone: { cx: 1400, cy: 560, w: 430 },
        },
        edition: {
          type: { x: 900, y: 250, w: 880, base: 184, align: "left" },
          phone: { cx: 500, cy: 560, w: 440 },
        },
        close: { w: 1300, focus: 0.33, foot: 16 },
        share: { w: 1738, dx: 32, focus: 0.24 },
        wall: {
          tile: 300,
          cols: 6,
          rows: 3,
          hot: 8,
          rx: 52,
          rz: -26,
          scale: 1.1,
        },
        caught: {
          type: { x: 150, y: 250, w: 880, base: 184, align: "left" },
          phone: { cx: 1420, cy: 560, w: 440 },
          punch: { cx: 1440, w: 860, focus: 0.3, at: 560 },
        },
        langs: {
          a: { x: 150, y: 120, w: 760, base: 140, align: "left" },
          b: { x: 1010, y: 120, w: 760, base: 140, align: "right" },
          semi: { x: 960, y: 40, size: 330 },
          phones: [
            { cx: 560, cy: 1030, w: 520, ry: 18, rz: -4 },
            { cx: 1360, cy: 1030, w: 520, ry: -18, rz: 4 },
          ],
        },
        flash: { cx: 960, cy: 546, w: 484 },
        end: {
          logo: 150,
          logoY: 240,
          url: 168,
          sub: 64,
          x: 150,
          align: "left",
          phone: { cx: 1580, cy: 580, w: 400, ry: -22, rx: 8, rz: -3 },
        },
      };
}

function css(W, H, L) {
  const P = PH;
  const sw = P.w - 2 * P.bezel;
  const sh = P.h - 2 * P.bezel;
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
    `.phone { position: absolute; left: 0; top: 0; width: ${P.w}px; height: ${P.h}px; transform-style: preserve-3d; visibility: hidden; opacity: 0; }`,
    `.ph-shadow { position: absolute; inset: 9% 8%; border-radius: 90px; background: rgba(10,10,10,0.3); box-shadow: 0 0 110px 70px rgba(10,10,10,0.3); transform: translate3d(34px, 60px, -${P.depth + 70}px); }`,
    ".ink .ph-shadow { background: rgba(0,0,0,0.6); box-shadow: 0 0 110px 70px rgba(0,0,0,0.6); }",
    ".ph-edge { position: absolute; inset: 0; border-radius: 108px; }",
    ".ph-front { position: absolute; inset: 0; border-radius: 108px; background: #0a0a0a; box-shadow: inset 0 0 0 5px #a39e94, inset 0 0 0 7px #55524c; }",
    `.ph-screen { position: absolute; left: ${P.bezel}px; top: ${P.bezel}px; width: ${sw}px; height: ${sh}px; border-radius: 88px; overflow: hidden; background: #0a0a0a; }`,
    ".ph-img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }",
    ".ph-island { position: absolute; left: 50%; top: 1.45%; width: 28.5%; height: 3.85%; margin-left: -14.25%; border-radius: 999px; background: #000; }",
    ".ph-glare { position: absolute; top: -10%; bottom: -10%; left: 0; width: 60%; background: linear-gradient(100deg, rgba(255,255,255,0) 20%, rgba(255,255,255,0.26) 50%, rgba(255,255,255,0) 80%); }",
    // S1: columns of the Today list rushing past.
    `.streams { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform: rotate(${L.streams.rot}deg); }`,
    `.stream { position: absolute; top: -1100px; width: ${L.streams.w}px; opacity: 0.3; }`,
    "#p-noise-s0 { height: auto; }",
    ".stream img { display: block; width: 100%; }",
    ".rig { position: absolute; inset: 0; transform-style: preserve-3d; }",
    // Kinetic type.
    '.type { position: absolute; font-family: "EB Garamond Variable", serif; font-weight: 500; line-height: 1.0; letter-spacing: -0.02em; }',
    ".type .row { display: block; overflow: hidden; padding: 0.04em 0.06em 0.14em; margin: -0.04em -0.06em -0.14em; white-space: nowrap; }",
    ".type .w { display: inline-block; position: relative; isolation: isolate; }",
    ".type .em { font-style: italic; }",
    ".type .mk { position: absolute; left: -0.15em; right: -0.15em; top: 0.14em; bottom: -0.1em; background: #f5c518; transform-origin: 0 50%; z-index: -1; }",
    ".sun .type .mk { background: #f7f7f5; }",
    '.semi { position: absolute; font-family: "EB Garamond Variable", serif; font-weight: 500; line-height: 1; color: #f5c518; }',
    // S4c: the wall of screens.
    `.wall-tilt { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform: rotateX(${L.wall.rx}deg); transform-style: preserve-3d; }`,
    ".wall { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-style: preserve-3d; }",
    ".tile { position: absolute; border-radius: 13%/6%; overflow: hidden; border: 5px solid #2c2c2a; background: #0a0a0a; visibility: hidden; opacity: 0; }",
    ".tile img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; opacity: 0.42; }",
    ".tile.hot { border-color: #f5c518; } .tile.hot img { opacity: 1; }",
    ".disc { position: absolute; border-radius: 50%; background: #f5c518; }",
    // The close pass runs off the bottom of the frame; the ground takes the last lines instead of the frame edge.
    `.foot { position: absolute; left: 0; right: 0; bottom: 0; height: ${L.close.foot}%; background: linear-gradient(rgba(10,10,10,0), #0a0a0a ${L.tall ? 50 : 28}%); }`,
    // End card.
    ".end { position: absolute; }",
    `.end .logo { display: inline-block; width: ${L.end.logo}px; height: ${L.end.logo}px; }`,
    ".logo svg { width: 100%; height: 100%; display: block; }",
    ".end .logo svg rect { fill: #0a0a0a; } .end .logo svg path { fill: #f5c518; }",
    `.url { margin-top: 36px; font-weight: 800; font-size: ${L.end.url}px; line-height: 1; letter-spacing: -0.035em; white-space: nowrap; }`,
    ".url .c { position: relative; display: inline-block; isolation: isolate; }",
    // "/ios" twice: ink on yellow below, and a yellow-on-ink copy above that a clip-path reveals from the left.
    ".url .c2 { position: absolute; inset: 0.04em -0.06em -0.06em -0.03em; background: #0a0a0a; border-radius: 0.1em; overflow: hidden; }",
    ".url .c2 b { position: absolute; left: 0.03em; top: -0.04em; font-weight: inherit; color: #f5c518; }",
    `.sub { margin-top: 40px; font-weight: 700; font-size: ${L.end.sub}px; letter-spacing: -0.01em; }`,
    `.note { display: inline-block; margin-top: 24px; padding: 12px 28px; border-radius: 999px; background: #0a0a0a; color: #f5c518; font-weight: 700; font-size: ${Math.round(L.end.sub * 0.62)}px; }`,
    ".grain { position: absolute; inset: -128px; pointer-events: none; opacity: 0.09; mix-blend-mode: overlay; background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='256' height='256'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.6 -0.3'/%3E%3C/filter%3E%3Crect width='256' height='256' filter='url(%23n)'/%3E%3C/svg%3E\"); }",
  ]
    .map((l) => `      ${l}`)
    .join("\n")}\n`;
}

const shot = (lang, name) => `assets/shots/${lang}-${name}.webp`;

/** One phone. screens: the images stacked in its screen, first on top at the start. */
function phone(id, lang, screens) {
  const edges = Array.from({ length: PH.layers }, (_, i) => {
    const k = i / (PH.layers - 1);
    // Lit band: bright near the front chamfer, mid grey through the body, dark at the back.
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
        `<img class="ph-img" id="${id}-s${i}" src="${shot(s.lang ?? lang, s.name ?? s)}" alt="" style="z-index:${screens.length - i}">`
    )
    .join("");
  return (
    '<div class="phone" id="' +
    id +
    '"><div class="ph-shadow"></div>' +
    edges +
    '<div class="ph-front"><div class="ph-screen">' +
    imgs +
    '<div class="ph-island" style="z-index:50"></div><div class="ph-glare" id="' +
    id +
    '-glare" style="z-index:51"></div></div></div></div>'
  );
}

/** A block of kinetic type; rows of words from plan().blocks. Font size shrinks to fit the widest row. */
const fit = (rows, box) =>
  Math.round(
    Math.min(
      box.base,
      box.w /
        (Math.max(...rows.map((r) => r.map((w) => w.text).join(" ").length)) *
          0.45)
    )
  );
function typeBlock(id, rows, box, size = fit(rows, box)) {
  const body = rows
    .map(
      (r) =>
        `<span class="row">${r.map((w) => `<span class="w${w.em ? " em" : ""}" id="${id}-w${w.i}">${w.mark ? `<i class="mk" id="${id}-m${w.i}"></i>` : ""}${w.text}</span>`).join(" ")}</span>`
    )
    .join("");
  return `<p class="type" id="${id}" style="left:${box.x}px;top:${box.y}px;width:${box.w}px;font-size:${size}px;text-align:${box.align}">${body}</p>`;
}

function html(W, H, p) {
  const L = layout(W, H);
  const lang = p.lang;
  const other = lang === "vi" ? "en" : "vi";
  const cfg = {
    W,
    H,
    S,
    L,
    TOTAL,
    FPS,
    PH,
    cues: p.cues,
    blocks: p.blocks,
    slash: p.slash,
  };
  const clip = (id, cls, from, to, track, body) =>
    `<div id="${id}" class="clip scene ${cls}" data-start="${from}" data-duration="${to - from}" data-track-index="${track}" data-track-kind="graphics">\n        ${body}\n      </div>`;
  const streams = Array.from({ length: L.streams.cols }, (_, i) => {
    const x =
      (i - (L.streams.cols - 1) / 2) * (L.streams.w + L.streams.gap) -
      L.streams.w / 2;
    const img = `<img src="${shot(lang, "stream")}" alt="">`;
    return `<div class="stream" id="stream-${i}" style="left:${x}px">${img}${img}</div>`;
  }).join("");
  const W4 = L.wall;
  const tw = W4.tile,
    th = Math.round((W4.tile * 2868) / 1320),
    gx = tw + 44,
    gy = th + 44;
  const tiles = Array.from({ length: W4.cols * W4.rows }, (_, i) => {
    const c = i % W4.cols,
      r = Math.floor(i / W4.cols);
    const x = (c - (W4.cols - 1) / 2) * gx - tw / 2,
      y = (r - (W4.rows - 1) / 2) * gy - th / 2 + (c % 2 ? gy / 2 : 0);
    const hot = i === W4.hot;
    return `<div class="tile${hot ? " hot" : ""}" id="tile-${i}" style="left:${x}px;top:${y}px;width:${tw}px;height:${th}px"><img src="${shot(lang, hot ? SCREENS[0] : SCREENS[1 + ((i * 4 + r) % 6)])}" alt=""></div>`;
  }).join("");
  const size4 = Math.min(
    fit(p.blocks["l4-0"], L.langs.a),
    fit(p.blocks["l4-1"], L.langs.b)
  );
  const E = L.end;
  const endBox =
    E.align === "center"
      ? `left:0;right:0;top:${E.logoY}px;text-align:center`
      : `left:${E.x}px;top:${E.logoY}px;text-align:left`;
  const semi = L.langs.semi;

  return (
    '<!doctype html>\n<html lang="' +
    lang +
    '">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=' +
    W +
    ", height=" +
    H +
    '" />\n' +
    '    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js" integrity="sha384-sG0Hv1tP1lZCk9KQmrIbY/XNwi+OY84GQqhMscbnsoBFqAz8KNCil1kvfL3Hbbk2" crossorigin="anonymous"></script>\n    <style>\n' +
    FONTS +
    css(W, H, L) +
    "    </style>\n  </head>\n  <body>\n" +
    '    <div id="root" data-composition-id="main" data-start="0" data-duration="' +
    TOTAL +
    '" data-width="' +
    W +
    '" data-height="' +
    H +
    '">\n\n      ' +
    [
      "<!-- 1 Noise: the Today list rushes past, in the phone and in columns behind it; the first half of line 1 -->",
      clip(
        "s-noise",
        "ink",
        S.noise,
        S.calm,
        1,
        `<div class="cam" id="noise-cam"><div class="streams">${streams}</div><div class="stage"><div class="rig" id="rig-noise">${phone("p-noise", lang, ["stream"])}</div></div>${typeBlock("t1", p.blocks["l1-0"], L.noise)}</div>`
      ),
      "<!-- 2 Calm: the same phone, the same place, on yellow; the list has stopped on today's ranked stories; the second half of line 1 -->",
      clip(
        "s-calm",
        "sun",
        S.calm,
        S.edition,
        2,
        `<div class="cam" id="calm-cam"><div class="stage"><div class="rig" id="rig-calm">${phone("p-calm", lang, ["02-today"])}</div></div>${typeBlock("t2", p.blocks["l1-1"], L.calm.type)}</div>`
      ),
      "<!-- 3 Edition: line 2; the screen swipes on the line's words -->",
      clip(
        "s-edition",
        "paper",
        S.edition,
        S.close,
        3,
        `<div class="cam" id="edition-cam"><div class="stage"><div class="rig" id="rig-edition">${phone("p-ed", lang, ["01-feed", ...p.cues.l2.map((c) => c.screen), "03-story"])}</div></div>${typeBlock("t3", p.blocks["l2-0"], L.edition.type)}</div>`
      ),
      "<!-- 4 Showcase: close pass on the story, match cut to the share card, the wall of screens -->",
      clip(
        "s-show",
        "ink",
        S.close,
        S.caught,
        4,
        `<div class="cam" id="show-cam"><div class="stage"><div class="rig" id="rig-close">${phone("p-close", lang, ["03-story", "04-share"])}</div><div class="wall-tilt"><div class="wall" id="wall">${tiles}</div></div></div><div class="foot" id="foot"></div></div>`
      ),
      "<!-- 5 Caught up: line 3; punch in on the check -->",
      clip(
        "s-caught",
        "sun",
        S.caught,
        S.langs,
        5,
        `<div class="cam" id="caught-cam"><div class="stage"><div class="rig" id="rig-caught">${phone("p-up", lang, ["01-feed", "09-caughtup"])}</div></div>${typeBlock("t5", p.blocks["l3-0"], L.caught.type)}</div>`
      ),
      "<!-- 6 Two languages: line 4 across the semicolon -->",
      clip(
        "s-langs",
        "ink",
        S.langs,
        S.flash,
        6,
        '<div class="cam" id="langs-cam"><div class="semi" id="semi" style="left:' +
          semi.x +
          "px;top:" +
          semi.y +
          "px;font-size:" +
          semi.size +
          'px;margin-left:-0.14em">;</div><div class="stage">' +
          '<div class="rig" id="rig-langs">' +
          phone("p-la", lang, ["02-today", "03-story"]) +
          phone("p-lb", lang, [
            { lang: other, name: "02-today" },
            { lang: other, name: "03-story" },
          ]) +
          "</div>" +
          "</div>" +
          typeBlock("t6a", p.blocks["l4-0"], L.langs.a, size4) +
          typeBlock("t6b", p.blocks["l4-1"], L.langs.b, size4) +
          "</div>"
      ),
      "<!-- 7 Flash: every screen on the eighth notes while a yellow disc grows into the end card -->",
      clip(
        "s-flash",
        "paper",
        S.flash,
        S.end,
        7,
        `<div class="cam" id="flash-cam"><div class="disc" id="flash-disc" style="left:${L.flash.cx - 200}px;top:${L.flash.cy - 200}px;width:400px;height:400px"></div><div class="stage">${phone("p-flash", lang, SCREENS)}</div></div>`
      ),
      "<!-- 8 End card -->",
      clip(
        "s-end",
        "sun",
        S.end,
        TOTAL,
        8,
        `<div class="cam" id="end-cam"><div class="stage"><div class="rig" id="rig-end">${phone("p-end", lang, ["02-today"])}</div></div><div class="end" style="${endBox}"><div class="logo" id="end-logo">${logoSvg}</div><p class="url" id="end-url">aidr.today<span class="c">/ios<span class="c2" id="end-mk"><b>/ios</b></span></span></p><p class="sub" id="end-sub">${p.script.end.sub}</p><p><span class="note" id="end-note">${p.script.end.note}</span></p></div></div>`
      ),
      `<div id="s-grain" class="clip scene" data-start="0" data-duration="${TOTAL}" data-track-index="9" data-track-kind="graphics"><div class="grain" id="grain"></div></div>`,
      audioTags(p),
    ].join("\n      ") +
    "\n    </div>\n    <script>\nconst CFG = " +
    JSON.stringify(cfg) +
    ";\n" +
    read("scripts/timeline.js") +
    "\n    </script>\n  </body>\n</html>\n"
  );
}

/** A still cover: the hook, one phone in 3D with the ranked Today list, the status and the link. Snapshot it at 0.5 s. */
function cover(W, H, p) {
  const L = layout(W, H);
  const tall = H > W;
  const lang = p.lang;
  const head = tall
    ? { x: 80, y: 240, size: lang === "vi" ? 124 : 128, w: 940 }
    : { x: 110, y: 250, size: lang === "vi" ? 150 : 156, w: 1200 };
  const place = (cx, cy, w, ry, rx, rz) =>
    `translate3d(${cx - PH.w / 2}px,${cy - PH.h / 2}px,0) rotateY(${ry}deg) rotateX(${rx}deg) rotate(${rz}deg) scale(${w / PH.w})`;
  const t = tall
    ? place(560, 1540, 640, -12, 8, -3)
    : place(1530, 545, 440, -18, 6, -3);
  return (
    '<!doctype html>\n<html lang="' +
    lang +
    '">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=' +
    W +
    ", height=" +
    H +
    '" />\n' +
    '    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js" integrity="sha384-sG0Hv1tP1lZCk9KQmrIbY/XNwi+OY84GQqhMscbnsoBFqAz8KNCil1kvfL3Hbbk2" crossorigin="anonymous"></script>\n    <style>\n' +
    FONTS +
    css(W, H, L) +
    "      .phone { visibility: visible; opacity: 1; }\n" +
    "      .cover-head { position: absolute; left: " +
    head.x +
    "px; top: " +
    head.y +
    "px; width: " +
    head.w +
    'px; font-family: "EB Garamond Variable", serif; font-weight: 500; font-size: ' +
    head.size +
    "px; line-height: 0.98; letter-spacing: -0.02em; white-space: nowrap; }\n" +
    "      .cover-head em { font-style: italic; position: relative; isolation: isolate; }\n" +
    "      .cover-head em::before { content: ''; position: absolute; left: -0.12em; right: -0.1em; top: 0.16em; bottom: -0.06em; background: #f7f7f5; z-index: -1; }\n" +
    "      .cover-pill { position: absolute; left: " +
    head.x +
    "px; top: " +
    Math.round(head.y + head.size * 2.3 + 56) +
    "px; display: inline-flex; align-items: center; gap: 22px; padding: 16px 40px 16px 16px; border-radius: 999px; background: #0a0a0a; color: #f5c518; font-weight: 800; font-size: " +
    (tall ? 46 : 52) +
    "px; white-space: nowrap; }\n" +
    "      .cover-pill .logo { width: " +
    (tall ? 72 : 80) +
    "px; height: " +
    (tall ? 72 : 80) +
    "px; }\n    </style>\n  </head>\n  <body>\n" +
    '    <div id="root" class="sun" data-composition-id="main" data-start="0" data-duration="1" data-width="' +
    W +
    '" data-height="' +
    H +
    '">\n' +
    '      <div class="clip scene sun" data-start="0" data-duration="1" data-track-index="1">\n        <div class="stage">' +
    phone("c-a", lang, ["02-today"])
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
buildDrop();
for (const lang of ["en", "vi"]) {
  const p = plan(lang);
  buildBed(p);
  for (const [sub, W, H] of [
    ["", 1920, 1080],
    ["9x16", 1080, 1920],
  ]) {
    const name = [lang === "vi" ? "vi" : "", sub].filter(Boolean).join("-");
    const dir = join(ROOT, name);
    if (name) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), pkg(`promo-ios-launch-${name}`));
      writeFileSync(join(dir, "hyperframes.json"), read("hyperframes.json"));
    }
    writeFileSync(join(dir, "index.html"), html(W, H, p));
    mkdirSync(join(dir, "cover"), { recursive: true });
    writeFileSync(join(dir, "cover/index.html"), cover(W, H, p));
  }
}
// Copy assets last, once the beds and the line-1 parts exist.
for (const name of [
  "9x16",
  "vi",
  "vi-9x16",
  "cover",
  "9x16/cover",
  "vi/cover",
  "vi-9x16/cover",
]) {
  rmSync(join(ROOT, name, "assets"), { recursive: true, force: true });
  cpSync(join(ROOT, "assets"), join(ROOT, name, "assets"), { recursive: true });
}
console.log("built", JSON.stringify(S));
