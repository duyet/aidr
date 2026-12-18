#!/usr/bin/env node
// Write one cut of the film to index.html: portrait (9:16, 1080x1920, default) or landscape (16:9, 1920x1080).
// HyperFrames allows one root composition per project, so render one, then build and render the other.
//   node scripts/build.mjs [portrait|landscape]
// Times are film seconds. The phone plate (assets/plate.mp4, scripts/plate.mjs) starts at PLATE_AT; every tap and
// freeze below is that plate's time plus PLATE_AT, read from data/plate.json. Music is 120 BPM: cuts sit on 0.5 s.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const plate = JSON.parse(readFileSync(join(ROOT, "data/plate.json"), "utf8"));
const papers = JSON.parse(readFileSync(join(ROOT, "data/papers.json"), "utf8"));
const logoSvg = readFileSync(join(ROOT, "assets/logo.svg"), "utf8").replace(
  /<!--.*?-->\s*/s,
  ""
);

const DURATION = 20;
const PLATE_AT = 2;
const PLATE_LEN = 15.6;
const SRC_W = 1206;
const SRC_H = 2622;
const tap = Object.fromEntries(
  plate.taps.map((t) => [
    t.label,
    { t: +(t.plate + PLATE_AT).toFixed(3), x: t.x, y: t.y },
  ])
);
const freeze = plate.segments
  .filter((s) => s.freezeAt)
  .map((s) => +(s.freezeAt + PLATE_AT).toFixed(3));

// Real titles from https://aidr.today/api/papers (data/papers.json): the hook's wall.
const titles = [
  ...papers.papers.map((p) => p.title),
  ...papers.catalog.trending.map((p) => p.title),
  ...papers.catalog.recent.map((p) => p.title),
].map((t) => t.replace("{\\deg}", "°"));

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
    lift: 1.2,
    dot: 120,
    cols: 3,
    wallFont: 40,
    hookSize: 168,
    titleSize: 150,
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
    lift: 1.4,
    dot: 150,
    cols: 5,
    wallFont: 32,
    hookSize: 150,
    titleSize: 150,
    capSize: 100,
    endTitle: 116,
    logo: 200,
  },
};

const CAPTIONS = [
  {
    id: "c1",
    at: 2.15,
    html: 'Right in your <span class="mk">daily brief.</span>',
  },
  {
    id: "c2",
    at: freeze[0] - 0.05,
    html: 'The whole paper, in <span class="mk">one sentence.</span>',
  },
  { id: "c3", at: 5.75, html: 'Drawn as a <span class="mk">diagram.</span>' },
  {
    id: "c4",
    at: 6.9,
    html: '<span class="mk k1">Problem.</span> <span class="mk k2">Idea.</span> <span class="mk k3">Steps.</span>',
  },
  {
    id: "c5",
    at: freeze[1] - 0.05,
    html: 'Plus what it <span class="mk">actually found.</span>',
  },
  { id: "c6", at: 9.65, html: 'A new one <span class="mk">every day.</span>' },
  { id: "c7", at: 11.25, html: 'Full paper? <span class="mk">One tap.</span>' },
  {
    id: "c8",
    at: 14.2,
    html: 'Or just read <span class="mk">the story.</span>',
  },
  {
    id: "c9",
    at: 15.9,
    html: 'Save the ones <span class="mk">you love.</span>',
  },
];
const CAPTIONS_OUT = 16.75;

// Sound: [id, file, start, volume]. Taps land 2 frames before the press so the click reads with it.
const SFX = [
  ["s-slam1", "slam", 0.0, 0.7],
  ["s-slam2", "slam", 0.5, 0.75],
  ["s-wipe", "whoosh", 0.92, 0.55],
  ["s-rise", "whoosh", 1.92, 0.6],
  ["s-lift1", "lift", freeze[0], 0.6],
  ["s-settle1", "settle", freeze[0] + 1.42, 0.5],
  ["s-swipe1", "swipe", 5.72, 0.45],
  ["s-lift2", "lift", freeze[1], 0.6],
  ["s-settle2", "settle", freeze[1] + 1.42, 0.5],
  ["s-swipe2", "swipe", 9.7, 0.45],
  ["s-pages", "pages", 12.0, 0.55],
  ["s-push", "swipe", 14.4, 0.4],
  ["s-heart", "heart", tap.heart.t, 0.6],
  ["s-riser", "riser", 15.5, 0.45],
  ["s-exit", "whoosh", 16.75, 0.5],
  ["s-sting", "sting", 17.25, 0.8],
  ...Object.values(tap).map((k, i) => [`s-tap${i}`, "tap", k.t - 0.07, 0.65]),
  ["s-tap-end", "tap", 18.53, 0.65],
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
  const g = geometry(f);
  const portrait = name === "portrait";
  const r = (n) => +n.toFixed(2);
  const wall = Array.from(
    { length: f.cols },
    (_, c) =>
      `<div class="col" id="col${c}">${Array.from({ length: 3 }, () =>
        titles
          .filter((_, i) => i % f.cols === c)
          .map((t) => `<p>${t.replace(/&/g, "&amp;")}</p>`)
          .join("")
      ).join("")}</div>`
  ).join("");
  const capCss = portrait
    ? `left:60px;right:60px;top:96px;height:300px;justify-content:center;text-align:center;`
    : `left:120px;width:880px;top:0;bottom:0;justify-content:flex-start;text-align:left;`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${f.W}, height=${f.H}" />
    <title>AI;DR — Paper of the day (${portrait ? "9:16" : "16:9"})</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      @font-face { font-family: "Source Sans 3 Variable"; font-weight: 200 900; font-display: block;
        src: url("assets/fonts/captured-source-sans-3-latin-wght-normal-BqRLTx4X.woff2") format("woff2"); }
      @font-face { font-family: "EB Garamond Variable"; font-weight: 400 800; font-display: block;
        src: url("assets/fonts/captured-eb-garamond-latin-wght-normal-CRpggXlh.woff2") format("woff2"); }
      :root { --ink: #0a0a0a; --paper: #f7f7f5; --yellow: #f5c518; --soft: #fdf6d8; --amber: #b45309; }
      body { margin: 0; background: var(--paper); }
      #root { position: relative; width: ${f.W}px; height: ${f.H}px; overflow: hidden; background: var(--paper);
        font-family: "Source Sans 3 Variable", sans-serif; }
      .layer { position: absolute; inset: 0; }
      .serif { font-family: "EB Garamond Variable", Georgia, serif; font-weight: 500; letter-spacing: -0.02em; }
      .mono { font-family: "DejaVu Sans Mono", ui-monospace, monospace; }

      /* Hook: ink field, a wall of the real paper titles rushing up, then the yellow title card. */
      #hook { background: var(--ink); overflow: hidden; }
      #wall { position: absolute; left: -25%; top: -30%; width: 150%; height: 160%; display: flex; gap: 48px;
        transform: rotate(-9deg); }
      .col { flex: 1; color: rgba(247, 247, 245, 0.2); font-size: ${f.wallFont}px; line-height: 1.18; font-weight: 600; }
      .col p { margin: 0 0 26px; }
      #hookText { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center;
        align-items: center; text-align: center; color: var(--paper); font-size: ${f.hookSize}px; line-height: 0.96; }
      #hookText div { will-change: transform; }
      #hookText .ai { color: var(--yellow); }
      #title { background: var(--yellow); clip-path: inset(100% 0 0 0); display: flex; flex-direction: column;
        justify-content: center; align-items: ${portrait ? "center" : "flex-start"}; padding: 0 ${portrait ? 0 : 150}px;
        text-align: ${portrait ? "center" : "left"}; color: var(--ink); }
      .pill { display: inline-block; background: var(--ink); color: var(--yellow); font-size: ${portrait ? 34 : 30}px;
        font-weight: 700; letter-spacing: 0.18em; padding: 12px 22px 10px; border-radius: 999px; }
      #title h1 { transform-origin: ${portrait ? "50% 50%" : "0 50%"}; margin: 34px 0 0; font-size: ${f.titleSize}px; line-height: 0.95; }
      #title h1 span { display: block; }
      #title p { margin: 34px 0 0; font-size: ${portrait ? 46 : 44}px; font-weight: 500; }

      /* Captions: ink serif with a yellow marker behind the words that matter. */
      .cap { position: absolute; ${capCss} display: flex; align-items: center; }
      .line { position: absolute; left: 0; right: 0; top: 50%; font-size: ${f.capSize}px;
        line-height: 1.02; color: var(--ink); opacity: 0; }
      .mk { background: linear-gradient(var(--yellow), var(--yellow)) no-repeat 0 88% / 0% 42%; padding: 0 4px;
        margin: 0 -4px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }

      /* The phone: a plain wrapper the camera moves; plate, finger and lifted cards all live in plate pixels. */
      #cam { position: absolute; left: ${r(g.left)}px; top: ${r(g.top)}px; width: ${r(g.phoneW)}px;
        height: ${r(g.phoneH)}px; transform-origin: 0 0; }
      #tilt { position: absolute; inset: 0; transform-origin: 50% 50%; }
      .body { position: absolute; inset: 0; border-radius: ${r(g.phoneW * 0.135)}px;
        background: linear-gradient(145deg, #3a3a3c, #121214 40%, #2a2a2c); padding: 0;
        box-shadow: 0 50px 90px rgba(10, 10, 10, 0.28), 0 12px 24px rgba(10, 10, 10, 0.18),
          inset 0 0 0 2px rgba(255, 255, 255, 0.08); }
      .screen { position: absolute; left: ${f.bezel}px; top: ${f.bezel}px; width: ${r(g.screenW)}px;
        height: ${r(g.screenH)}px; border-radius: ${r(g.phoneW * 0.135 - f.bezel)}px; overflow: hidden; background: #1c1a1b; }
      .src { position: absolute; left: 0; top: 0; width: ${SRC_W}px; height: ${SRC_H}px; transform-origin: 0 0;
        transform: scale(${g.k}); }
      #float { position: absolute; left: ${f.bezel}px; top: ${f.bezel}px; width: ${SRC_W}px; height: ${SRC_H}px;
        transform-origin: 0 0; transform: scale(${g.k}); pointer-events: none; }
      #plate { position: absolute; left: 0; top: 0; width: ${SRC_W}px; height: ${SRC_H}px; }
      #dim { position: absolute; inset: 0; background: #000; opacity: 0; }
      .dot { position: absolute; left: 0; top: 0; width: ${f.dot}px; height: ${f.dot}px; margin: -${f.dot / 2}px 0 0 -${f.dot / 2}px;
        border-radius: 50%; background: rgba(255, 255, 255, 0.55); border: ${r(f.dot * 0.04)}px solid rgba(255, 255, 255, 0.95);
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45); box-sizing: border-box; opacity: 0; }
      .ring { position: absolute; left: 0; top: 0; width: ${f.dot}px; height: ${f.dot}px; margin: -${f.dot / 2}px 0 0 -${f.dot / 2}px;
        border-radius: 50%; border: ${r(f.dot * 0.06)}px solid rgba(255, 255, 255, 0.9); box-sizing: border-box; opacity: 0; }
      .card { position: absolute; left: 46px; width: 1115px; border-radius: 40px; opacity: 0;
        box-shadow: 0 70px 130px rgba(0, 0, 0, 0.55), 0 0 0 2px rgba(255, 255, 255, 0.06); }
      #card1 { top: 1820px; height: 399px; }
      #card2 { top: 936px; height: 526px; overflow: hidden; }
      #card2 img { display: block; width: 1115px; height: 526px; }
      #card2 .edge { position: absolute; inset: 0; border: 4px solid #b39236; border-radius: 40px; }
      #card2 .bar { position: absolute; left: 52px; top: 232px; width: 640px; height: 12px; background: var(--yellow);
        border-radius: 6px; transform-origin: 0 50%; transform: scaleX(0); }
      #heart { position: absolute; left: 144px; top: 1746px; width: 160px; height: 160px; margin: -80px 0 0 -80px; opacity: 0; }
      #heartRing { position: absolute; left: 144px; top: 1746px; width: 160px; height: 160px; margin: -80px 0 0 -80px;
        border-radius: 50%; border: 10px solid #ff375f; box-sizing: border-box; opacity: 0; }

      /* End card. */
      #end { background: var(--yellow); clip-path: inset(100% 0 0 0); display: flex; flex-direction: column;
        justify-content: center; align-items: center; text-align: center; color: var(--ink); }
      #endLogo { width: ${f.logo}px; height: ${f.logo}px; filter: drop-shadow(0 18px 30px rgba(10, 10, 10, 0.22)); }
      #endLogo svg { width: 100%; height: 100%; }
      #endLogo svg rect { fill: var(--ink); }
      #endLogo svg path { fill: var(--yellow); }
      #end h2 { margin: ${portrait ? 54 : 34}px 0 0; font-size: ${f.endTitle}px; line-height: 0.95; }
      #end p { margin: ${portrait ? 26 : 18}px 0 0; font-size: ${portrait ? 44 : 40}px; font-weight: 500; }
      #url { position: relative; margin-top: ${portrait ? 60 : 40}px; background: var(--ink); color: var(--paper);
        font-size: ${portrait ? 60 : 52}px; font-weight: 700; padding: 22px 46px 24px; border-radius: 999px; letter-spacing: -0.01em; }
      #url b { color: var(--yellow); font-weight: 700; }
      #endDot { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; margin: -48px 0 0 -48px; border-radius: 50%;
        background: rgba(255, 255, 255, 0.55); border: 4px solid #fff; box-sizing: border-box;
        box-shadow: 0 8px 26px rgba(0, 0, 0, 0.35); opacity: 0; }
      #endRing { position: absolute; left: 50%; top: 50%; width: 96px; height: 96px; margin: -48px 0 0 -48px;
        border-radius: 50%; border: 6px solid #fff; box-sizing: border-box; opacity: 0; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-width="${f.W}" data-height="${f.H}" data-duration="${DURATION}">
      <div class="cap">${CAPTIONS.map((c) => `<div class="line serif" id="${c.id}">${c.html}</div>`).join("")}</div>

      <div id="cam"><div id="tilt">
        <div class="body">
          <div class="screen"><div class="src">
            <video id="plate" src="assets/plate.mp4" data-start="${PLATE_AT}" data-duration="${PLATE_LEN}" data-track-index="0" muted playsinline></video>
            <div id="dim"></div>
            <div class="ring" id="ring"></div>
            <div class="dot" id="dot"></div>
          </div></div>
          <div id="float">
            <img class="card" id="card1" src="assets/cards/one-sentence.png" alt="" />
            <div class="card" id="card2"><img src="assets/cards/result.png" alt="" /><div class="edge"></div><div class="bar" id="bar2"></div></div>
            <div id="heartRing"></div>
            <svg id="heart" viewBox="0 0 24 24"><path fill="#ff375f" d="M12 21.4 10.6 20C5.4 15.4 2 12.3 2 8.5 2 5.4 4.4 3 7.5 3c1.7 0 3.4.8 4.5 2.1C13.1 3.8 14.8 3 16.5 3 19.6 3 22 5.4 22 8.5c0 3.8-3.4 6.9-8.6 11.5L12 21.4z"/></svg>
          </div>
        </div>
      </div></div>

      <div class="layer" id="hook">
        <div id="wall">${wall}</div>
        <div id="hookText" class="serif"><div id="h1">Too many</div><div id="h2"><span class="ai">AI</span> papers.</div></div>
      </div>
      <div class="layer" id="title">
        <div><span class="pill mono" id="newPill">NEW</span></div>
        <h1 class="serif"><span id="t1">Paper</span><span id="t2">of the day</span></h1>
        <p id="t3">One AI paper a day, explained.</p>
      </div>

      <div class="layer" id="end">
        <div id="endLogo">${logoSvg}</div>
        <h2 class="serif" id="e1">Paper of the day</h2>
        <p id="e2">Now in AI;DR for iPhone</p>
        <div id="url"><span>aidr.today<b>/ios</b></span><div id="endRing"></div><div id="endDot"></div></div>
      </div>

      <audio id="bed1" src="assets/music/bed.mp3" data-start="0" data-duration="16" data-track-index="10" data-volume="0.5"></audio>
      <audio id="bed2" src="assets/music/bed.mp3" data-start="16" data-media-start="15" data-duration="4" data-track-index="11" data-volume="0.5"></audio>
      ${SFX.map(([id, file, at, vol], i) => `<audio id="${id}" src="assets/sfx/${file}.mp3" data-start="${r(at)}" data-track-index="${20 + i}" data-volume="${vol}"></audio>`).join("\n      ")}
    </div>
    <script>
      const G = ${JSON.stringify({ ...g, bezel: f.bezel, target: f.target, targetTop: f.targetTop, minTop: f.minTop, lift: f.lift, H: f.H })};
      const TAPS = ${JSON.stringify(Object.values(tap))};
      const FREEZE = ${JSON.stringify(freeze)};
      const CAPS = ${JSON.stringify(CAPTIONS.map(({ id, at }) => ({ id, at })))};
      const tl = gsap.timeline({ paused: true });
      gsap.set("#tilt", { transformPerspective: 2400 });
      gsap.set(".line", { yPercent: -50 });

      // Camera: put source pixel (fx, fy) at a frame point, at scale s. Origin of #cam is its top-left.
      // In 9:16 the phone's top never rises past minTop, so it stays clear of the captions.
      const frame = (fx, fy, s, tx = G.target[0], ty = G.target[1]) => {
        const y0 = Math.max(ty, G.minTop + s * (G.bezel + G.k * fy));
        return { x: tx - G.left - s * (G.bezel + G.k * fx), y: y0 - G.top - s * (G.bezel + G.k * fy), scale: s };
      };
      const REST = { x: 0, y: 0, scale: 1 };

      // 0.0-2.0 hook
      tl.fromTo("#wall .col:nth-child(odd)", { yPercent: 0 }, { yPercent: -22, duration: 2.1, ease: "none" }, 0);
      tl.fromTo("#wall .col:nth-child(even)", { yPercent: -18 }, { yPercent: -2, duration: 2.1, ease: "none" }, 0);
      tl.fromTo("#h1", { scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.28, ease: "expo.out" }, 0.0);
      tl.fromTo("#h2", { scale: 1.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.28, ease: "expo.out" }, 0.5);
      tl.to("#hookText", { scale: 1.06, duration: 1.0, ease: "none" }, 0.5);
      tl.to("#title", { clipPath: "inset(0% 0 0 0)", duration: 0.32, ease: "expo.out" }, 0.98);
      tl.fromTo("#newPill", { scale: 0.4, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: "back.out(1.4)" }, 1.06);
      tl.fromTo("#t1", { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.42, ease: "expo.out" }, 1.0);
      tl.fromTo("#t2", { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.42, ease: "expo.out" }, 1.08);
      tl.fromTo("#title h1", { scale: 1 }, { scale: 1.04, duration: 0.95, ease: "none" }, 1.0);
      tl.fromTo("#t3", { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.35, ease: "power3.out" }, 1.5);
      tl.set("#hook", { opacity: 0 }, 1.3);
      tl.to("#title", { yPercent: -100, duration: 0.45, ease: "expo.inOut" }, 1.92);

      // 2.0 the phone rises straight into a close look at the top of Today
      const menu = frame(330, 360, 1.55, G.target[0], G.targetTop);
      tl.fromTo("#cam", { x: menu.x, y: menu.y + G.H, scale: 1.55 }, { ...menu, duration: 0.6, ease: "expo.out" }, 1.95);
      tl.fromTo("#tilt", { rotationX: 38, rotationZ: -4 }, { rotationX: 0, rotationZ: 0, duration: 0.7, ease: "expo.out" }, 1.95);
      tl.to("#cam", { ...REST, duration: 0.5, ease: "power3.inOut" }, 3.6);

      // Taps: a finger dot glides in, presses, rings out. Close taps travel from one to the next.
      TAPS.forEach((k, i) => {
        const prev = TAPS[i - 1];
        const next = TAPS[i + 1];
        if (prev && k.t - prev.t < 1.2) {
          tl.to("#dot", { x: k.x, y: k.y, duration: 0.32, ease: "power2.inOut" }, k.t - 0.4);
        } else {
          tl.set("#dot", { x: k.x + 90, y: k.y + 150, scale: 1.15, opacity: 0 }, k.t - 0.5);
          tl.to("#dot", { opacity: 1, duration: 0.15, ease: "power1.out" }, k.t - 0.5);
          tl.to("#dot", { x: k.x, y: k.y, duration: 0.38, ease: "power2.out" }, k.t - 0.5);
        }
        tl.to("#dot", { scale: 0.78, duration: 0.08, ease: "power2.in" }, k.t - 0.08);
        tl.to("#dot", { scale: 1, duration: 0.2, ease: "power2.out" }, k.t);
        tl.set("#ring", { x: k.x, y: k.y }, k.t);
        tl.fromTo("#ring", { scale: 0.6, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: 0.5, ease: "power2.out", immediateRender: false }, k.t);
        if (!(next && next.t - k.t < 1.2)) tl.to("#dot", { opacity: 0, duration: 0.2, ease: "power1.in" }, k.t + 0.22);
      });

      // Lift-outs: the screen freezes, dims, and the card rises off the glass toward the viewer.
      const lift = (sel, t) => {
        tl.to("#dim", { opacity: 0.62, duration: 0.3, ease: "power2.out" }, t);
        tl.to("#cam", { scale: 0.97, x: G.phoneW * 0.015, y: G.phoneH * 0.015, duration: 0.4, ease: "power2.out" }, t);
        tl.set(sel, { opacity: 1 }, t);
        tl.fromTo(sel, { y: 0, scale: 1, rotationX: 0 }, { y: -170, scale: G.lift, rotationX: 6, transformPerspective: 1800,
          duration: 0.5, ease: "expo.out" }, t + 0.02);
        tl.to(sel, { y: -150, duration: 0.84, ease: "sine.inOut" }, t + 0.52);
        tl.to(sel, { y: 0, scale: 1, rotationX: 0, duration: 0.24, ease: "power2.in" }, t + 1.36);
        tl.set(sel, { opacity: 0 }, t + 1.6);
        tl.to("#dim", { opacity: 0, duration: 0.25, ease: "power2.in" }, t + 1.36);
        tl.to("#cam", { ...REST, duration: 0.3, ease: "power2.inOut" }, t + 1.36);
      };
      lift("#card1", FREEZE[0]);
      lift("#card2", FREEZE[1]);
      tl.to("#bar2", { scaleX: 1, duration: 0.45, ease: "power3.out" }, FREEZE[1] + 0.45);

      // The sections scroll by, then the earlier papers: the phone turns a little each way.
      tl.to("#tilt", { rotationY: -9, duration: 2.2, ease: "sine.inOut" }, 5.75);
      tl.to("#tilt", { rotationY: 0, duration: 0.3, ease: "power2.inOut" }, FREEZE[1] - 0.1);
      tl.to("#tilt", { rotationY: 9, duration: 1.5, ease: "sine.inOut" }, 9.65);
      tl.to("#cam", { scale: 1.04, x: -G.phoneW * 0.02, y: -G.phoneH * 0.01, duration: 1.5, ease: "sine.inOut" }, 9.65);

      // Read the paper: push to the button, then ride the PDF pages.
      tl.to("#tilt", { rotationY: 0, duration: 0.4, ease: "power2.inOut" }, 11.15);
      tl.to("#cam", { ...frame(330, 1300, 1.5), duration: 0.42, ease: "power3.inOut" }, 11.12);
      tl.to("#cam", { ...frame(603, 1250, 1.22), duration: 0.45, ease: "power3.inOut" }, 11.95);
      tl.to("#tilt", { rotationX: 8, duration: 0.5, ease: "power2.out" }, 11.95);
      tl.to("#cam", { ...frame(603, 1150, 1.3), duration: 1.15, ease: "none" }, 12.4);
      tl.to("#tilt", { rotationX: 0, duration: 0.35, ease: "power2.inOut" }, 13.35);
      tl.to("#cam", { ...frame(260, 300, 1.55, G.target[0], G.targetTop), duration: 0.35, ease: "power3.inOut" }, 13.38);

      // Done, then The story: back to the whole phone, then in on the story's summary, then the heart.
      tl.to("#cam", { ...REST, duration: 0.4, ease: "power3.inOut" }, 13.86);
      tl.to("#cam", { ...frame(603, 1150, 1.42), duration: 0.55, ease: "power3.inOut" }, 14.62);
      tl.to("#cam", { ...frame(603, 1230, 1.48), duration: 0.58, ease: "none" }, 15.17);
      tl.to("#cam", { ...frame(560, 1560, 1.3), duration: 0.5, ease: "power3.inOut" }, 15.75);
      tl.fromTo("#heart", { scale: 0.2, opacity: 0 }, { scale: 2.4, opacity: 1, duration: 0.3, ease: "back.out(2)", immediateRender: false }, TAPS[5].t + 0.02);
      tl.to("#heart", { scale: 3.1, opacity: 0, y: -140, duration: 0.45, ease: "power2.in" }, TAPS[5].t + 0.34);
      tl.fromTo("#heartRing", { scale: 0.5, opacity: 1 }, { scale: 4, opacity: 0, duration: 0.6, ease: "power2.out", immediateRender: false }, TAPS[5].t + 0.02);

      // 16.75 exit: the phone falls away, the yellow end card climbs over it on the beat at 17.
      tl.to("#cam", { y: "+=" + G.H * 0.9, scale: 0.85, duration: 0.5, ease: "power3.in" }, 16.72);
      tl.to("#tilt", { rotationX: -28, duration: 0.5, ease: "power3.in" }, 16.72);
      tl.to("#end", { clipPath: "inset(0% 0 0 0)", duration: 0.32, ease: "expo.out" }, 16.95);
      tl.fromTo("#endLogo", { scale: 0.2, rotation: -18, opacity: 0 }, { scale: 1, rotation: 0, opacity: 1, duration: 0.6, ease: "expo.out" }, 17.22);
      tl.fromTo("#e1", { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: "expo.out" }, 17.45);
      tl.fromTo("#e2", { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: "power3.out" }, 17.65);
      tl.fromTo("#url", { y: 30, scale: 0.9, opacity: 0 }, { y: 0, scale: 1, opacity: 1, duration: 0.45, ease: "expo.out" }, 17.85);
      tl.fromTo("#endDot", { x: 140, y: 170, opacity: 0, scale: 1.15 }, { x: 60, y: 6, opacity: 1, duration: 0.4, ease: "power2.out" }, 18.15);
      tl.to("#endDot", { scale: 0.78, duration: 0.08, ease: "power2.in" }, 18.52);
      tl.to("#url", { scale: 0.96, duration: 0.08, ease: "power2.in" }, 18.52);
      tl.to("#endDot", { scale: 1, duration: 0.2, ease: "power2.out" }, 18.6);
      tl.to("#url", { scale: 1, duration: 0.25, ease: "power2.out" }, 18.6);
      tl.set("#endRing", { x: 60, y: 6 }, 18.6);
      tl.fromTo("#endRing", { scale: 0.6, opacity: 0.9 }, { scale: 2.6, opacity: 0, duration: 0.5, ease: "power2.out", immediateRender: false }, 18.6);
      tl.to("#endDot", { opacity: 0, duration: 0.25 }, 18.85);
      tl.to("#endLogo", { scale: 1.04, duration: 2.4, ease: "sine.inOut" }, 17.82);

      // Captions: words rise in, the marker sweeps, the line lifts out at the next one.
      CAPS.forEach((c, i) => {
        const end = i + 1 < CAPS.length ? CAPS[i + 1].at : ${CAPTIONS_OUT};
        tl.fromTo("#" + c.id, { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: 0.38, ease: "expo.out" }, c.at);
        if (c.id !== "c4") tl.to("#" + c.id + " .mk", { backgroundSize: "100% 42%", duration: 0.35, ease: "power2.out" }, c.at + 0.3);
        tl.to("#" + c.id, { opacity: 0, y: -26, duration: 0.18, ease: "power2.in" }, end - 0.16);
      });
      tl.to("#c4 .k1", { backgroundSize: "100% 42%", duration: 0.25, ease: "power2.out" }, 7.0);
      tl.to("#c4 .k2", { backgroundSize: "100% 42%", duration: 0.25, ease: "power2.out" }, 7.28);
      tl.to("#c4 .k3", { backgroundSize: "100% 42%", duration: 0.25, ease: "power2.out" }, 7.56);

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
console.log("wrote index.html", name);
