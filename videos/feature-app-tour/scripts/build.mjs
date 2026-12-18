#!/usr/bin/env node
// Write one cut of the app-tour film to index.html: portrait (9:16, 1080x1920, default) or landscape (16:9, 1920x1080).
// HyperFrames allows one root composition per project, so render one, then build and render the other.
//   node scripts/build.mjs [portrait|landscape]
// Every time here is derived: gestures come from data/plate.json (scripts/plate.mjs) shifted by PLATE_AT, and each
// voice line is anchored to the gesture it talks about, so a recut of the plate moves the voice with it.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const plate = JSON.parse(read("data/plate.json"));
const script = JSON.parse(read("data/script.json"));
const edition = JSON.parse(read("data/public.json"));
const logoSvg = read("assets/logo.svg").replace(/<!--.*?-->\s*/s, "");

const PLATE_AT = 2.7;
const SRC_W = 1206;
const SRC_H = 2622;
const r = (n) => +n.toFixed(3);
const g = Object.fromEntries(
  plate.gestures.map((x) => [
    x.label,
    {
      ...x,
      at: r(x.at + PLATE_AT),
      ...(x.to && { to: { ...x.to, at: r(x.to.at + PLATE_AT) } }),
    },
  ])
);
const todayEnd = r(
  plate.segments.find((s) => s.label === "today").end + PLATE_AT
);
const END_AT = Math.round((g["swipe-next"].to.at + 0.75) * 2) / 2;

// Voice: wav length and word times per line, and the caption tokens aligned to the spoken words.
const lines = Object.fromEntries(
  script.lines.map((l) => [
    l.id,
    {
      ...l,
      len: +execFileSync("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        join(ROOT, `assets/voice/${l.id}.wav`),
      ]).toString(),
      words: JSON.parse(read(`assets/voice/${l.id}.words.json`)),
    },
  ])
);
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function align(text, words) {
  let j = 0;
  return text.split(/\s+/).map((tok) => {
    const want = norm(tok);
    let got = "";
    const start = words[j]?.start;
    while (j < words.length && got.length < want.length)
      got += norm(words[j++].text);
    if (got !== want)
      throw new Error(
        `caption word "${tok}" does not match the voice ("${got}")`
      );
    return { text: tok, start };
  });
}

// Each part plays [from, to) of a line's wav at film time `at`; parts with `cap` set a caption.
// `key` words get the yellow marker as they are spoken. Lines 2 and 3 split into two captions
// where the named word is spoken; line 2's halves play back to back.
const splitAt = (id, text) =>
  r(lines[id].words.find((w) => w.text === text).start - 0.04);
const L2_SPLIT = splitAt("l2", "It");
const L3_SPLIT = splitAt("l3", "Pull");
const PARTS = [
  { id: "v1", line: "l1", at: 0.15 },
  { id: "v2a", line: "l2", at: 2.5, to: L2_SPLIT, cap: true, key: ["iPhone."] },
  {
    id: "v2b",
    line: "l2",
    at: r(2.5 + L2_SPLIT),
    from: L2_SPLIT,
    cap: true,
    key: ["fifteen."],
  },
  {
    id: "v3a",
    line: "l3",
    at: r(g.story.at - 0.24),
    to: L3_SPLIT,
    cap: true,
    key: ["Tap", "story"],
  },
  {
    id: "v3b",
    line: "l3",
    at: r(g["pull-1"].at - 0.23),
    from: L3_SPLIT,
    cap: true,
    key: ["next", "one."],
  },
  {
    id: "v4",
    line: "l4",
    at: r(g["swipe-up"].at - 0.22),
    cap: true,
    key: ["swipe"],
  },
  {
    id: "v5",
    line: "l5",
    at: r(g.heart.at - 0.06),
    cap: true,
    key: ["heart."],
  },
  { id: "v6", line: "l6", at: END_AT + 0.3 },
].map((p) => {
  const line = lines[p.line];
  const from = p.from ?? 0;
  const to = p.to ?? line.len;
  const spoken = p.cap
    ? align(line.text, line.words)
    : line.words.map((w) => ({ text: w.text, start: w.start }));
  const words = spoken
    .filter((w) => w.start >= from && w.start < to)
    .map((w) => ({ ...w, at: r(p.at + w.start - from) }));
  return { ...p, from, to, words, end: r(p.at + to - from) };
});
for (const [a, b] of PARTS.slice(0, -1).map((p, i) => [p, PARTS[i + 1]]))
  if (a.end > b.at - (a.line === b.line ? 0 : 0.1))
    throw new Error(`voice ${a.id} ends at ${a.end}, over ${b.id} at ${b.at}`);
const part = Object.fromEntries(PARTS.map((p) => [p.id, p]));
const word = (id, text, nth = 0) =>
  part[id].words.filter((w) => w.text === text)[nth].at;
const DURATION = Math.ceil((part.v6.end + 0.6) * 10) / 10;
const CAPS = PARTS.filter((p) => p.cap).map((p, i, all) => ({
  ...p,
  out: r(Math.min(all[i + 1]?.at ?? END_AT - 0.3, p.end + 1.6, END_AT - 0.3)),
}));

// The bed's groove stops at 16 s and rings out. A second copy, cut in under the first card swipe on the beat grid,
// puts that ring-out on the end card.
const BED_CUT = Math.round(g["swipe-next"].at * 2) / 2;
const BED_JUMP = Math.round((BED_CUT - (16 - (END_AT - BED_CUT))) * 2) / 2;

// One bed track for the film: the first copy up to BED_CUT, the ring-out copy after it, ducked about 9 dB under
// every voice part with short ramps, so the voice sits well above the music.
const duck = PARTS.map(
  (p) =>
    `min(clip((t-${r(p.at - 0.2)})/0.15,0,1),clip((${r(p.end + 0.3)}-t)/0.3,0,1))`
).reduce((a, b) => `max(${a},${b})`);
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-i",
  join(ROOT, "assets/music/bed.mp3"),
  "-filter_complex",
  `[0]atrim=0:${BED_CUT},asetpts=PTS-STARTPTS[a];[0]atrim=start=${r(BED_CUT - BED_JUMP)},asetpts=PTS-STARTPTS[b];` +
    `[a][b]acrossfade=d=0.06,atrim=0:${DURATION},volume='1-0.65*${duck}':eval=frame[out]`,
  "-map",
  "[out]",
  "-ar",
  "48000",
  join(ROOT, "assets/music/bed-film.wav"),
]);

// Hook: today's real headlines (data/public.json, https://aidr.today/api/public), English only, and none about deaths.
const titles = edition.stories
  .map((s) => s.title)
  .filter((t) => /^[\x20-\x7E’'—–]+$/.test(t) && !/death/i.test(t));

const FORMATS = {
  portrait: {
    W: 1080,
    H: 1920,
    screenW: 640,
    bezel: 16,
    top: 430,
    target: [540, 1090],
    targetTop: 780,
    minTop: 412,
    dot: 120,
    countSize: 380,
    hookSize: 96,
    rowFont: 34,
    capSize: 80,
    endTitle: 120,
    logo: 230,
  },
  landscape: {
    W: 1920,
    H: 1080,
    screenH: 950,
    bezel: 12,
    right: 250,
    target: [1395, 560],
    targetTop: 420,
    minTop: -99999,
    dot: 150,
    countSize: 330,
    hookSize: 88,
    rowFont: 30,
    capSize: 100,
    endTitle: 116,
    logo: 200,
  },
};

const SFX = [
  ["s-tick", "tick", 0.32, 0.55],
  ["s-hit", "hit", word("v1", "AI") - 0.02, 0.6],
  ["s-out", "whoosh", 2.42, 0.5],
  ...Object.values(g).flatMap((x, i) =>
    x.to
      ? [
          [
            `s-g${i}`,
            x.label.startsWith("pull") ? "pull" : "swipe",
            x.at - 0.05,
            0.55,
          ],
        ]
      : [[`s-g${i}`, "tap", x.at - 0.07, 0.65]]
  ),
  ["s-heart", "heart", g.heart.at + 0.02, 0.55],
  ["s-riser", "riser", END_AT - 1.5, 0.35],
  ["s-exit", "whoosh", END_AT - 0.3, 0.5],
  ["s-sting", "sting", END_AT + 0.15, 0.7],
  ["s-url", "tap", word("v6", "iOS.") - 0.07, 0.65],
];

function geometry(f) {
  const k = f.screenW ? f.screenW / SRC_W : f.screenH / SRC_H;
  const screenW = SRC_W * k;
  const screenH = SRC_H * k;
  const phoneW = screenW + 2 * f.bezel;
  const phoneH = screenH + 2 * f.bezel;
  const left = f.right != null ? f.W - f.right - phoneW : (f.W - phoneW) / 2;
  const top = f.top ?? (f.H - phoneH) / 2;
  return { k, screenW, screenH, phoneW, phoneH, left, top };
}

function html(name, f) {
  const geo = geometry(f);
  const portrait = name === "portrait";
  const px = (n) => +n.toFixed(2);
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const rows = Array.from({ length: 4 }, () => titles)
    .flat()
    .map(
      (t, i) =>
        `<p><b class="mono">${String(i + 1).padStart(3, "0")}</b>${esc(t)}</p>`
    )
    .join("");
  const capCss = portrait
    ? "left:60px;right:60px;top:96px;height:300px;text-align:center;"
    : "left:120px;width:880px;top:0;bottom:0;text-align:left;";
  const capHtml = CAPS.map(
    (c) =>
      `<div class="line serif" id="${c.id}">${c.words
        .map(
          (w, i) =>
            `<span class="w${c.key.includes(w.text) ? " mk" : ""}" id="${c.id}w${i}">${esc(w.text)}</span>`
        )
        .join(" ")}</div>`
  ).join("");
  const hookWords = part.v1.words.slice(-3);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${f.W}, height=${f.H}" />
    <title>AI;DR for iPhone — app tour (${portrait ? "9:16" : "16:9"})</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      @font-face { font-family: "Source Sans 3 Variable"; font-weight: 200 900; font-display: block;
        src: url("assets/fonts/captured-source-sans-3-latin-wght-normal-BqRLTx4X.woff2") format("woff2"); }
      @font-face { font-family: "EB Garamond Variable"; font-weight: 400 800; font-display: block;
        src: url("assets/fonts/captured-eb-garamond-latin-wght-normal-CRpggXlh.woff2") format("woff2"); }
      :root { --ink: #0a0a0a; --paper: #f7f7f5; --yellow: #f5c518; }
      body { margin: 0; background: var(--paper); }
      #root { position: relative; width: ${f.W}px; height: ${f.H}px; overflow: hidden; background: var(--paper);
        font-family: "Source Sans 3 Variable", sans-serif; }
      .layer { position: absolute; inset: 0; }
      .serif { font-family: "EB Garamond Variable", Georgia, serif; font-weight: 500; letter-spacing: -0.02em; }
      .mono { font-family: "DejaVu Sans Mono", ui-monospace, monospace; }

      /* Hook: ink field, today's ranked headlines rushing up, the day's count in the middle. */
      #hook { background: var(--ink); overflow: hidden; }
      #rows { position: absolute; left: ${portrait ? 60 : 120}px; right: ${portrait ? 60 : 120}px; top: 0;
        color: rgba(247, 247, 245, 0.16); font-size: ${f.rowFont}px; line-height: 1.2; font-weight: 600; }
      #rows p { margin: 0; padding: 18px 0; border-bottom: 1px solid rgba(247, 247, 245, 0.08); white-space: nowrap;
        overflow: hidden; text-overflow: ellipsis; }
      #rows b { color: rgba(245, 197, 24, 0.45); font-weight: 400; margin-right: 26px; font-size: 0.8em; }
      #hookText { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
        align-items: center; text-align: center; color: var(--paper); }
      #count { font-size: ${f.countSize}px; line-height: 0.85; font-variant-numeric: lining-nums tabular-nums; }
      #hookLine { font-size: ${f.hookSize}px; line-height: 1; margin-top: 18px; }
      #hookLine span { display: inline-block; opacity: 0; }
      #hookLine .ai { color: var(--yellow); }

      /* Captions: ink serif words that land with the voice; key words get the yellow marker. */
      .cap { position: absolute; ${capCss} }
      #capBand { position: absolute; left: 0; right: 0; top: 0; height: 470px;
        background: linear-gradient(var(--paper) 78%, rgba(247, 247, 245, 0)); }
      .line { position: absolute; left: 0; right: 0; top: 50%; font-size: ${f.capSize}px; line-height: 1.02;
        color: var(--ink); opacity: 0; }
      .w { display: inline-block; opacity: 0; }
      .mk { background: linear-gradient(var(--yellow), var(--yellow)) no-repeat 0 88% / 0% 42%; padding: 0 4px; margin: 0 -4px; }

      /* The phone: a plain wrapper the camera moves; plate, finger and overlays all live in plate pixels. */
      #cam { position: absolute; left: ${px(geo.left)}px; top: ${px(geo.top)}px; width: ${px(geo.phoneW)}px;
        height: ${px(geo.phoneH)}px; transform-origin: 0 0; }
      #tilt { position: absolute; inset: 0; transform-origin: 50% 50%; }
      .body { position: absolute; inset: 0; border-radius: ${px(geo.phoneW * 0.135)}px;
        background: linear-gradient(145deg, #3a3a3c, #121214 40%, #2a2a2c);
        box-shadow: 0 50px 90px rgba(10, 10, 10, 0.28), 0 12px 24px rgba(10, 10, 10, 0.18),
          inset 0 0 0 2px rgba(255, 255, 255, 0.08); }
      .screen { position: absolute; left: ${f.bezel}px; top: ${f.bezel}px; width: ${px(geo.screenW)}px;
        height: ${px(geo.screenH)}px; border-radius: ${px(geo.phoneW * 0.135 - f.bezel)}px; overflow: hidden; background: #1c1a1b; }
      .src { position: absolute; left: 0; top: 0; width: ${SRC_W}px; height: ${SRC_H}px; transform-origin: 0 0;
        transform: scale(${geo.k}); }
      #plate { position: absolute; left: 0; top: 0; width: ${SRC_W}px; height: ${SRC_H}px; }
      #u128 { position: absolute; left: 48px; top: 524px; width: 198px; height: 10px; border-radius: 5px;
        background: var(--yellow); transform-origin: 0 50%; }
      #box15 { position: absolute; left: 264px; top: 452px; width: 280px; height: 76px; border-radius: 22px;
        border: 7px solid var(--yellow); box-sizing: border-box; opacity: 0; box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0); }
      .dot, .ghost, .ring { position: absolute; left: 0; top: 0; width: ${f.dot}px; height: ${f.dot}px;
        margin: -${f.dot / 2}px 0 0 -${f.dot / 2}px; border-radius: 50%; box-sizing: border-box; opacity: 0; }
      .dot { background: rgba(255, 255, 255, 0.55); border: ${px(f.dot * 0.04)}px solid rgba(255, 255, 255, 0.95);
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45); }
      .ghost { background: rgba(255, 255, 255, 0.5); }
      .ring { border: ${px(f.dot * 0.06)}px solid rgba(255, 255, 255, 0.9); }
      #heart { position: absolute; left: ${g.heart.x}px; top: ${g.heart.y}px; width: 160px; height: 160px; margin: -80px 0 0 -80px; opacity: 0; }
      #heartRing { position: absolute; left: ${g.heart.x}px; top: ${g.heart.y}px; width: 160px; height: 160px; margin: -80px 0 0 -80px;
        border-radius: 50%; border: 10px solid #ff375f; box-sizing: border-box; opacity: 0; }

      /* End card. */
      #end { background: var(--yellow); clip-path: inset(100% 0 0 0); display: flex; flex-direction: column;
        justify-content: center; align-items: center; text-align: center; color: var(--ink); }
      #endIn { display: flex; flex-direction: column; align-items: center; }
      #endLogo { width: ${f.logo}px; height: ${f.logo}px; filter: drop-shadow(0 18px 30px rgba(10, 10, 10, 0.22)); }
      #endLogo svg { width: 100%; height: 100%; }
      #endLogo svg rect { fill: var(--ink); }
      #endLogo svg path { fill: var(--yellow); }
      #end h2 { margin: ${portrait ? 54 : 34}px 0 0; font-size: ${f.endTitle}px; line-height: 0.95; }
      #end p { margin: ${portrait ? 26 : 18}px 0 0; font-size: ${portrait ? 44 : 40}px; font-weight: 500; }
      #url { position: relative; margin-top: ${portrait ? 60 : 40}px; background: var(--ink); color: var(--paper);
        font-size: ${portrait ? 60 : 52}px; font-weight: 700; padding: 22px 46px 24px; border-radius: 999px; letter-spacing: -0.01em; }
      #url b { color: var(--yellow); font-weight: 700; }
      #endDot, #endRing { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; margin: -48px 0 0 -48px;
        border-radius: 50%; box-sizing: border-box; opacity: 0; }
      #endDot { background: rgba(255, 255, 255, 0.55); border: 4px solid #fff; box-shadow: 0 8px 26px rgba(0, 0, 0, 0.35); }
      #endRing { border: 6px solid #fff; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-width="${f.W}" data-height="${f.H}" data-duration="${DURATION}">
      <div id="cam"><div id="tilt">
        <div class="body">
          <div class="screen"><div class="src">
            <video id="plate" src="assets/plate.mp4" data-start="${PLATE_AT}" data-duration="${plate.duration}" data-track-index="0" muted playsinline></video>
            <div id="u128"></div>
            <div id="box15"></div>
            <div id="heartRing"></div>
            <svg id="heart" viewBox="0 0 24 24"><path fill="#ff375f" d="M12 21.4 10.6 20C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.5L12 21.4z"/></svg>
            <div class="ghost" id="gh3"></div><div class="ghost" id="gh2"></div><div class="ghost" id="gh1"></div>
            <div class="ring" id="ring"></div>
            <div class="dot" id="dot"></div>
          </div></div>
        </div>
      </div></div>
      ${portrait ? '<div id="capBand"></div>' : ""}
      <div class="cap">${capHtml}</div>

      <div class="layer" id="hook">
        <div id="rows">${rows}</div>
        <div id="hookText" class="serif">
          <div id="count">0</div>
          <div id="hookLine">${hookWords.map((w, i) => `<span id="hw${i}"${i === 0 ? ' class="ai"' : ""}>${esc(w.text)}</span>`).join(" ")}</div>
        </div>
      </div>

      <div class="layer" id="end">
        <div id="endIn">
        <div id="endLogo">${logoSvg}</div>
        <h2 class="serif" id="e1">AI;DR for iPhone</h2>
        <p id="e2">What's happening in AI today?</p>
        <div id="url"><span>aidr.today<b>/ios</b></span><div id="endRing"></div><div id="endDot"></div></div>
        </div>
      </div>

      <audio id="bed" src="assets/music/bed-film.wav" data-start="0" data-duration="${DURATION}" data-track-index="10" data-volume="0.36"></audio>
      ${PARTS.map((p, i) => `<audio id="${p.id}" src="assets/voice/${p.line}.wav" data-start="${p.at}" data-media-start="${r(p.from)}" data-duration="${r(p.to - p.from)}" data-track-index="${12 + i}" data-volume="1"></audio>`).join("\n      ")}
      ${SFX.map(([id, file, at, vol], i) => `<audio id="${id}" src="assets/sfx/${file}.mp3" data-start="${r(at)}" data-track-index="${30 + i}" data-volume="${vol}"></audio>`).join("\n      ")}
    </div>
    <script>
      const G = ${JSON.stringify({ ...geo, bezel: f.bezel, target: f.target, targetTop: f.targetTop, minTop: f.minTop, H: f.H })};
      const GEST = ${JSON.stringify(Object.values(g))};
      const T = ${JSON.stringify({
        todayEnd,
        END_AT,
        reads: word("v2b", "reads"),
        fifteen: word("v2b", "fifteen."),
        hook: hookWords.map((w) => w.at),
        num: [part.v1.words[1].at, part.v1.words[3].at + 0.3],
        title: part.v6.at,
        site: word("v6", "AI", 1),
        ios: word("v6", "iOS."),
      })};
      const CAPS = ${JSON.stringify(CAPS.map(({ id, at, out, words, key }) => ({ id, at, out, words: words.map((w) => w.at), key: words.map((w) => key.includes(w.text)) })))};
      const tl = gsap.timeline({ paused: true });
      gsap.set("#tilt", { transformPerspective: 2400 });
      gsap.set(".line", { yPercent: -50 });
      const byLabel = Object.fromEntries(GEST.map((x) => [x.label, x]));

      // Camera: put source pixel (fx, fy) at a frame point, at scale s. In 9:16 the phone's top stays below the
      // captions (minTop) unless that would push the point off the bottom; then it rises under the caption band.
      const frame = (fx, fy, s, tx = G.target[0], ty = G.target[1]) => {
        const y0 = Math.min(Math.max(ty, G.minTop + s * (G.bezel + G.k * fy)), G.H - 260);
        return { x: tx - G.left - s * (G.bezel + G.k * fx), y: y0 - G.top - s * (G.bezel + G.k * fy), scale: s };
      };
      const REST = { x: 0, y: 0, scale: 1 };
      const push = (fx, fy, s, at, dur = 0.4, ty) => tl.to("#cam", { ...frame(fx, fy, s, G.target[0], ty ?? G.target[1]), duration: dur, ease: "power3.inOut" }, at);
      const rest = (at, dur = 0.45) => tl.to("#cam", { ...REST, duration: dur, ease: "power3.inOut" }, at);
      // A slow push between moves, so the phone never sits still while the screen is still.
      const drift = (from, to) => to - from > 0.3 && tl.fromTo("#cam", { ...REST },
        { scale: 1.04, x: -G.phoneW * 0.02, y: -G.phoneH * 0.015, duration: to - from, ease: "sine.inOut", immediateRender: false }, from);

      // 0-2.7 hook: the day's ranked headlines rush up; the count climbs with the voice and lands on 128.
      tl.fromTo("#rows", { y: 0 }, { y: -G.H * 1.1, duration: 2.6, ease: "power1.in" }, 0);
      const n = { v: 0 };
      tl.fromTo(n, { v: 0 }, { v: 128, duration: T.num[1] - T.num[0], ease: "power2.out",
        onUpdate: () => { document.getElementById("count").textContent = Math.round(n.v); } }, T.num[0]);
      tl.fromTo("#count", { scale: 0.7, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: "expo.out" }, T.num[0] - 0.05);
      tl.to("#count", { color: "#f5c518", duration: 0.12 }, T.num[1] - 0.02);
      tl.fromTo("#count", { scale: 1.12 }, { scale: 1, duration: 0.4, ease: "expo.out", immediateRender: false }, T.num[1] - 0.02);
      T.hook.forEach((at, i) => tl.fromTo("#hw" + i, { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.3, ease: "expo.out" }, at));
      tl.to("#hookText", { scale: 1.05, duration: 1.2, ease: "none" }, 1.25);
      tl.to("#hook", { yPercent: -100, duration: 0.5, ease: "expo.inOut" }, 2.4);

      // 2.5 the phone rises into a close look at Today's header: 128 stories, 15 in the brief.
      const head = frame(450, 490, 1.8, G.target[0], G.targetTop);
      tl.fromTo("#cam", { x: head.x, y: head.y + G.H, scale: 1.8 }, { ...head, duration: 0.65, ease: "expo.out" }, 2.5);
      tl.fromTo("#tilt", { rotationX: 34, rotationZ: -4 }, { rotationX: 0, rotationZ: 0, duration: 0.75, ease: "expo.out" }, 2.5);
      tl.to("#cam", { ...frame(460, 490, 1.9, G.target[0], G.targetTop), duration: T.fifteen - 3.15, ease: "sine.inOut" }, 3.15);
      tl.fromTo("#u128", { scaleX: 0 }, { scaleX: 1, duration: 0.4, ease: "power3.out" }, T.reads);
      tl.fromTo("#box15", { scale: 1.25, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: "expo.out" }, T.fifteen);
      tl.to("#cam", { ...frame(470, 490, 2.0, G.target[0], G.targetTop), duration: T.todayEnd - 0.1 - T.fifteen, ease: "power2.out" }, T.fifteen);
      tl.to(["#u128", "#box15"], { opacity: 0, duration: 0.2 }, T.todayEnd - 0.15);
      rest(T.todayEnd - 0.1, 0.5);
      tl.to("#tilt", { rotationY: -8, duration: 1.0, ease: "sine.inOut" }, T.todayEnd);

      // The finger: each tap presses and rings; each drag presses, travels with a short trail and lifts.
      // Gestures close together hand the finger from one to the next instead of lifting it.
      const endOf = (x) => (x.to ? x.to.at : x.at);
      GEST.forEach((x, i) => {
        const prev = GEST[i - 1];
        const next = GEST[i + 1];
        const fromPrev = prev && x.at - endOf(prev) < 0.9;
        const toNext = next && next.at - endOf(x) < 0.9;
        if (fromPrev) {
          const p = prev.to ?? prev;
          tl.fromTo("#dot", { x: p.x, y: p.y }, { x: x.x, y: x.y, duration: Math.max(0.12, x.at - endOf(prev) - 0.2), ease: "power2.inOut", immediateRender: false }, endOf(prev) + 0.1);
        } else {
          tl.set("#dot", { x: x.x + 90, y: x.y + 150, scale: 1.15, opacity: 0 }, x.at - 0.5);
          tl.to("#dot", { opacity: 1, duration: 0.15, ease: "power1.out" }, x.at - 0.5);
          tl.to("#dot", { x: x.x, y: x.y, duration: 0.4, ease: "power2.out" }, x.at - 0.5);
        }
        tl.to("#dot", { scale: 0.78, duration: 0.08, ease: "power2.in" }, x.at - 0.08);
        tl.set("#ring", { x: x.x, y: x.y }, x.at);
        tl.fromTo("#ring", { scale: 0.6, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: 0.5, ease: "power2.out", immediateRender: false }, x.at);
        if (x.to) {
          const dur = x.to.at - x.at;
          tl.to("#dot", { x: x.to.x, y: x.to.y, duration: dur, ease: "power1.inOut" }, x.at);
          ["#gh1", "#gh2", "#gh3"].forEach((sel, j) => {
            const lag = 0.035 * (j + 1);
            tl.fromTo(sel, { x: x.x, y: x.y, scale: 0.8 - 0.12 * j, opacity: 0.32 - 0.09 * j },
              { x: x.to.x, y: x.to.y, duration: dur, ease: "power1.inOut", immediateRender: false }, x.at + lag);
            tl.to(sel, { opacity: 0, duration: 0.12 }, x.to.at + lag);
          });
        }
        tl.to("#dot", { scale: 1, duration: 0.2, ease: "power2.out" }, endOf(x));
        if (!toNext) tl.to("#dot", { opacity: 0, duration: 0.2, ease: "power1.in" }, endOf(x) + 0.2);
      });

      // Camera through the tour.
      const st = byLabel.story;
      tl.to("#tilt", { rotationY: 0, duration: 0.4, ease: "power2.inOut" }, st.at - 0.55);
      push(st.x, st.y, 1.35, st.at - 0.55);
      rest(st.at + 0.45);
      drift(st.at + 0.9, byLabel["pull-1"].at - 0.45);
      ["pull-1", "pull-2"].forEach((id, i) => {
        const x = byLabel[id];
        push(640, 1950, 1.3, x.at - 0.45, 0.4);
        tl.to("#tilt", { rotationX: 7, duration: 0.4, ease: "power2.out" }, x.at - 0.1);
        tl.to("#tilt", { rotationX: 0, duration: 0.4, ease: "power2.inOut" }, x.to.at + 0.15);
        rest(x.to.at + 0.2);
        drift(x.to.at + 0.65, (i === 0 ? byLabel["pull-2"] : byLabel.back).at - 0.45);
      });
      const bk = byLabel.back;
      push(260, 380, 1.5, bk.at - 0.45, 0.4, G.targetTop);
      const ft = byLabel["feed-tab"];
      push(ft.x, 2380, 1.45, ft.at - 0.42, 0.36);
      const su = byLabel["swipe-up"];
      rest(su.at + 0.05, 0.4);
      tl.fromTo("#tilt", { rotationX: 0 }, { rotationX: -8, duration: 0.18, ease: "power2.out", immediateRender: false }, su.at + 0.05);
      tl.to("#tilt", { rotationX: 0, duration: 0.5, ease: "power2.out" }, su.at + 0.25);
      const hr = byLabel.heart;
      drift(su.at + 0.5, hr.at - 0.5);
      push(700, 2080, 1.4, hr.at - 0.5, 0.45);
      tl.fromTo("#heart", { scale: 0.2, opacity: 0 }, { scale: 2.4, opacity: 1, duration: 0.3, ease: "back.out(2)", immediateRender: false }, hr.at + 0.02);
      tl.to("#heart", { scale: 3.1, opacity: 0, y: -140, duration: 0.45, ease: "power2.in" }, hr.at + 0.34);
      tl.fromTo("#heartRing", { scale: 0.5, opacity: 1 }, { scale: 4, opacity: 0, duration: 0.6, ease: "power2.out", immediateRender: false }, hr.at + 0.02);
      ["swipe-next"].forEach((id, i) => {
        const x = byLabel[id];
        if (i === 0) rest(x.at - 0.15, 0.4);
        tl.fromTo("#tilt", { rotationX: 0 }, { rotationX: -9, duration: 0.15, ease: "power2.out", immediateRender: false }, x.at);
        tl.to("#tilt", { rotationX: 0, duration: 0.45, ease: "power2.out" }, x.to.at);
      });
      tl.to("#cam", { scale: 1.06, x: -G.phoneW * 0.03, y: -G.phoneH * 0.02, duration: T.END_AT - 0.3 - (byLabel["swipe-next"].to.at + 0.1), ease: "sine.inOut" }, byLabel["swipe-next"].to.at + 0.1);

      // Exit: the phone falls away and the yellow end card climbs over it on the beat.
      tl.to("#cam", { y: "+=" + G.H * 0.9, scale: 0.85, duration: 0.5, ease: "power3.in" }, T.END_AT - 0.3);
      tl.to("#tilt", { rotationX: -28, duration: 0.5, ease: "power3.in" }, T.END_AT - 0.3);
      tl.to("#end", { clipPath: "inset(0% 0 0 0)", duration: 0.32, ease: "expo.out" }, T.END_AT - 0.05);
      tl.fromTo("#endLogo", { scale: 0.2, rotation: -18, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.6, ease: "expo.out" }, T.END_AT + 0.15);
      tl.fromTo("#e1", { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: "expo.out" }, T.title);
      tl.fromTo("#e2", { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: "power3.out" }, T.title + 0.4);
      tl.fromTo("#url", { y: 30, scale: 0.9, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.45, ease: "expo.out" }, T.site - 0.1);
      tl.fromTo("#endDot", { x: 140, y: 170, opacity: 0, scale: 1.15 }, { x: 60, y: 6, opacity: 1, duration: 0.4, ease: "power2.out" }, T.ios - 0.5);
      tl.to("#endDot", { scale: 0.78, duration: 0.08, ease: "power2.in" }, T.ios - 0.08);
      tl.to("#url", { scale: 0.96, duration: 0.08, ease: "power2.in" }, T.ios - 0.08);
      tl.to("#endDot", { scale: 1, duration: 0.2, ease: "power2.out" }, T.ios);
      tl.to("#url", { scale: 1, duration: 0.25, ease: "power2.out" }, T.ios);
      tl.set("#endRing", { x: 60, y: 6 }, T.ios);
      tl.fromTo("#endRing", { scale: 0.6, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: 0.5, ease: "power2.out", immediateRender: false }, T.ios);
      tl.to("#endDot", { opacity: 0, duration: 0.25 }, T.ios + 0.25);
      tl.to("#endLogo", { scale: 1.05, duration: ${DURATION} - T.END_AT - 0.75, ease: "sine.inOut" }, T.END_AT + 0.75);
      tl.fromTo("#endIn", { scale: 0.97 }, { scale: 1.04, duration: ${DURATION} - T.END_AT, ease: "none" }, T.END_AT);

      // Captions: the line appears with its first word; each word rises in as it is spoken; key words get the marker.
      CAPS.forEach((c) => {
        tl.set("#" + c.id, { opacity: 1 }, c.at - 0.02);
        c.words.forEach((at, i) => {
          const sel = "#" + c.id + "w" + i;
          tl.fromTo(sel, { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.3, ease: "expo.out" }, at);
          if (c.key[i]) tl.to(sel, { backgroundSize: "100% 42%", duration: 0.3, ease: "power2.out" }, at + 0.08);
        });
        tl.to("#" + c.id, { opacity: 0, y: -26, duration: 0.18, ease: "power2.in" }, c.out - 0.16);
      });

      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

const name = process.argv[2] ?? "portrait";
if (!FORMATS[name])
  throw new Error(
    `unknown format ${name}: use ${Object.keys(FORMATS).join(" or ")}`
  );
writeFileSync(join(ROOT, "index.html"), html(name, FORMATS[name]));
console.log(
  "wrote index.html",
  name,
  "duration",
  DURATION,
  "end card",
  END_AT,
  "bed cut",
  BED_CUT,
  "jump",
  BED_JUMP
);
console.log("voice", PARTS.map((p) => `${p.id}@${p.at}-${p.end}`).join(" "));
