import { esc, rich, siteHeader, fmt, sectionName } from "./kit.mjs";

const INK = "#1f1e1d", MUTE = "#64635d", GRID = "#1f1e1d1a", BASE = "#b9b6ad", HI = "#c99a06", SURF = "#ffffff";

function wrap(text, max) {
  const out = []; let line = "";
  for (const w of String(text).split(/\s+/)) { if ((line + " " + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  if (line) out.push(line);
  return out;
}
const tspans = (lines, x, y, lh, attrs = "") => '<text x="' + x + '" y="' + y + '" ' + attrs + ">" + lines.map((l, i) => '<tspan x="' + x + '" dy="' + (i ? lh : 0) + '">' + esc(l) + "</tspan>").join("") + "</text>";
const svg = (w, h, inner, label) => '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + "</title>" + inner + "</svg>";
const arrowDefs = '<defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="' + MUTE + '"/></marker></defs>';

// 1. Method pipeline: a deck flow drawn as boxes and arrows, fans included.
function pipeline(v) {
  const W = 600, n = v.stages.length, gap = 34, bw = (W - gap * (n - 1)) / n, bh = 64, vg = 12;
  const tallest = Math.max(...v.stages.map((s) => s.length));
  const H = tallest * bh + (tallest - 1) * vg + 8;
  const pos = v.stages.map((st, i) => { const tot = st.length * bh + (st.length - 1) * vg; return st.map((nd, j) => ({ nd, x: i * (bw + gap), y: (H - tot) / 2 + j * (bh + vg) })); });
  let g = arrowDefs;
  for (let i = 0; i < n - 1; i++) for (const a of pos[i]) for (const b of pos[i + 1]) g += '<path d="M' + (a.x + bw) + " " + (a.y + bh / 2) + " C" + (a.x + bw + gap / 2) + " " + (a.y + bh / 2) + " " + (b.x - gap / 2) + " " + (b.y + bh / 2) + " " + (b.x - 3) + " " + (b.y + bh / 2) + '" fill="none" stroke="' + MUTE + '" stroke-width="1.5" marker-end="url(#ah)"/>';
  for (const st of pos) for (const { nd, x, y } of st) {
    const fill = nd.tone === "accent" ? "#fdf6d8" : nd.tone === "good" ? "#e8f4eb" : SURF;
    g += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + bh + '" rx="8" fill="' + fill + '" stroke="' + (nd.tone === "accent" ? "#e8cf6a" : GRID) + '"/>' + tspans(wrap(nd.label, bw / 7.2), x + 10, y + 20, 14, 'font-size="12.5" font-weight="650" fill="' + INK + '"') + (nd.detail ? tspans(wrap(nd.detail, bw / 6).slice(0, wrap(nd.label, bw / 7.2).length > 1 ? 1 : 2), x + 10, y + 24 + wrap(nd.label, bw / 7.2).length * 14, 12, 'font-size="10.5" fill="' + MUTE + '"') : "");
  }
  return svg(W, H, g, "Method pipeline");
}

// 2. Results against baselines: one bar per row, value at the tip, the method's own bars highlighted.
function resultBars(v) {
  const W = 600, L = 150, R = 60, rh = 34, top = 6, H = top + v.bars.length * rh + 24;
  const x = (val) => L + (val / v.max) * (W - L - R);
  let g = "";
  for (const t of [0, 25, 50, 75, 100]) g += '<line x1="' + x(t) + '" x2="' + x(t) + '" y1="' + top + '" y2="' + (H - 20) + '" stroke="' + GRID + '"/><text x="' + x(t) + '" y="' + (H - 6) + '" font-size="10.5" fill="' + MUTE + '" text-anchor="middle" font-family="var(--mono)">' + t + (t === 100 ? "%" : "") + "</text>";
  v.bars.forEach((b, i) => {
    const y = top + i * rh + 7, h = 18, w = x(b.value) - L;
    g += '<g><title>' + esc(b.label + ": " + b.value + "%") + '</title><text x="' + (L - 10) + '" y="' + (y + 13) + '" font-size="12" fill="' + INK + '" text-anchor="end">' + esc(b.label) + '</text><path d="M' + L + " " + y + " h" + (w - 4) + " a4 4 0 0 1 4 4 v" + (h - 8) + " a4 4 0 0 1 -4 4 h-" + (w - 4) + ' z" fill="' + (b.highlight ? HI : BASE) + '"/><text x="' + (x(b.value) + 6) + '" y="' + (y + 13) + '" font-size="12" font-weight="600" fill="' + INK + '" font-family="var(--mono)">' + b.value + "%</text></g>";
  });
  return svg(W, H, g, "Results against baselines");
}

// 4. Attention against adoption, log scales, split at the medians.
function quadrant(papers, highlight) {
  const pts = papers.filter((p) => p.upvotes > 0 && p.stars > 0);
  const W = 600, H = 380, L = 54, B = 34, T = 10, R = 14;
  const lx = (v) => Math.log10(v), xs = pts.map((p) => lx(p.upvotes)), ys = pts.map((p) => lx(p.stars));
  const [x0, x1] = [Math.floor(Math.min(...xs) * 2) / 2, Math.ceil(Math.max(...xs) * 2) / 2], [y0, y1] = [Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))];
  const X = (v) => L + ((lx(v) - x0) / (x1 - x0)) * (W - L - R), Y = (v) => H - B - ((lx(v) - y0) / (y1 - y0)) * (H - B - T);
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const mu = med(pts.map((p) => p.upvotes)), ms = med(pts.map((p) => p.stars));
  let g = "";
  for (let e = y0; e <= y1; e++) { const v = 10 ** e; g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + GRID + '"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" font-size="10.5" fill="' + MUTE + '" text-anchor="end" font-family="var(--mono)">' + fmt(v) + "</text>"; }
  for (const v of [10, 20, 50, 100, 200]) if (lx(v) >= x0 && lx(v) <= x1) g += '<text x="' + X(v) + '" y="' + (H - B + 16) + '" font-size="10.5" fill="' + MUTE + '" text-anchor="middle" font-family="var(--mono)">' + v + "</text>";
  g += '<line x1="' + X(mu) + '" x2="' + X(mu) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + MUTE + '" stroke-width="1.5" stroke-dasharray="6 4"/><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(ms) + '" y2="' + Y(ms) + '" stroke="' + MUTE + '" stroke-width="1.5" stroke-dasharray="6 4"/>';
  g += '<text x="' + (X(mu) + 4) + '" y="' + (T + 10) + '" font-size="10.5" fill="' + MUTE + '">median ' + mu + ' upvotes</text><text x="' + (W - R) + '" y="' + (Y(ms) - 5) + '" font-size="10.5" fill="' + MUTE + '" text-anchor="end">median ' + ms + " stars</text>";
  const q = [["Discussed and used", W - R - 4, T + 26, "end"], ["Used, less discussed", L + 6, T + 26, "start"], ["Discussed, little code", W - R - 4, H - B - 8, "end"], ["Quiet so far", L + 6, H - B - 8, "start"]];
  for (const [t, x, y, a] of q) g += '<text x="' + x + '" y="' + y + '" font-size="11.5" font-weight="600" fill="' + MUTE + '" text-anchor="' + a + '">' + t + "</text>";
  const hi = new Set(highlight);
  for (const p of pts.filter((p) => !hi.has(p.id))) g += '<circle cx="' + X(p.upvotes) + '" cy="' + Y(p.stars) + '" r="4" fill="' + BASE + '" stroke="' + SURF + '" stroke-width="2"><title>' + esc(p.title + ": " + p.upvotes + " upvotes, " + p.stars + " stars") + "</title></circle>";
  for (const p of pts.filter((p) => hi.has(p.id))) g += '<circle cx="' + X(p.upvotes) + '" cy="' + Y(p.stars) + '" r="5" fill="' + HI + '" stroke="' + SURF + '" stroke-width="2"><title>' + esc(p.title) + '</title></circle><text x="' + (X(p.upvotes) > W - 130 ? X(p.upvotes) - 9 : X(p.upvotes) + 9) + '" y="' + (Y(p.stars) + 4) + '" font-size="11.5" font-weight="600" fill="' + INK + '" text-anchor="' + (X(p.upvotes) > W - 130 ? "end" : "start") + '">' + esc(p.title.split(":")[0]) + "</text>";
  g += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 2) + '" font-size="11" fill="' + MUTE + '" text-anchor="middle">Hugging Face upvotes (log)</text><text transform="translate(11 ' + (H / 2) + ') rotate(-90)" font-size="11" fill="' + MUTE + '" text-anchor="middle">GitHub stars (log)</text>';
  return { svg: svg(W, H, g, "Upvotes against GitHub stars"), n: pts.length, mu, ms };
}

// 6. Concept map: the paper in the middle, its terms around it, a line between terms that share a slide.
function conceptMap(deck, name) {
  const W = 600, H = 340, cx = W / 2, cy = H / 2, rx = 235, ry = 125;
  const terms = deck.glossary, n = terms.length;
  const pos = terms.map((t, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return { t, x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) }; });
  const onSlide = deck.slides.map((s) => new Set([s.lede, s.idea, s.takeaway.text].flat().filter((p) => p.term).map((p) => p.term)));
  let g = "";
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const k = onSlide.filter((s) => s.has(terms[i].id) && s.has(terms[j].id)).length; if (k) g += '<line x1="' + pos[i].x + '" y1="' + pos[i].y + '" x2="' + pos[j].x + '" y2="' + pos[j].y + '" stroke="' + BASE + '" stroke-width="' + (1 + k) + '"><title>' + esc(terms[i].term + " and " + terms[j].term + ": " + k + " shared slides") + "</title></line>"; }
  for (const p of pos) g += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p.x + '" y2="' + p.y + '" stroke="' + GRID + '" stroke-width="1"/>';
  g += '<rect x="' + (cx - 62) + '" y="' + (cy - 20) + '" width="124" height="40" rx="20" fill="' + INK + '"/><text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" font-size="13" font-weight="650" fill="#fff">' + esc(name) + "</text>";
  for (const p of pos) { const lines = wrap(p.t.term, 18), w = Math.max(...lines.map((l) => l.length)) * 7 + 22, h = lines.length * 14 + 20; g += '<g><title>' + esc(p.t.term + ": " + p.t.short) + '</title><rect x="' + (p.x - w / 2) + '" y="' + (p.y - h / 2) + '" width="' + w + '" height="' + h + '" rx="8" fill="#fdf6d8" stroke="#e8cf6a"/>' + tspans(lines, p.x, p.y - h / 2 + 15, 14, 'font-size="12" font-weight="600" text-anchor="middle" fill="' + INK + '"') + '<text x="' + p.x + '" y="' + (p.y + h / 2 - 5) + '" font-size="9.5" text-anchor="middle" fill="' + MUTE + '" font-family="var(--mono)">slide ' + p.t.slide + "</text></g>"; }
  return svg(W, H, g, "Concept map of the terms");
}

// 7. Rank slope between two replay days. Becomes a sparkline once a daily score is stored.
function slope(rows, papers) {
  const W = 600, H = 270, L = 90, R = 250, T = 22, step = 22;
  const y = (r) => T + (r - 1) * step;
  let g = '<text x="' + L + '" y="12" font-size="11" fill="' + MUTE + '" text-anchor="middle">Dec 11</text><text x="' + (W - R) + '" y="12" font-size="11" fill="' + MUTE + '" text-anchor="middle">Dec 14</text>';
  for (let r = 1; r <= 10; r++) g += '<text x="' + (L - 14) + '" y="' + (y(r) + 4) + '" font-size="10.5" fill="' + MUTE + '" text-anchor="end" font-family="var(--mono)">#' + r + "</text>";
  for (const { id, a, b } of rows) {
    const up = b < a, title = (papers[id]?.title || id).split(":")[0];
    g += '<g><title>' + esc(title + ": #" + a + " on Dec 11, #" + b + " on Dec 14") + '</title><line x1="' + L + '" y1="' + y(a) + '" x2="' + (W - R) + '" y2="' + y(b) + '" stroke="' + (up ? HI : BASE) + '" stroke-width="2" stroke-linecap="round"/><circle cx="' + L + '" cy="' + y(a) + '" r="4" fill="' + (up ? HI : BASE) + '" stroke="' + SURF + '" stroke-width="2"/><circle cx="' + (W - R) + '" cy="' + y(b) + '" r="4" fill="' + (up ? HI : BASE) + '" stroke="' + SURF + '" stroke-width="2"/><text x="' + (W - R + 12) + '" y="' + (y(b) + 4) + '" font-size="11.5" fill="' + INK + '"' + (up ? ' font-weight="650"' : "") + ">#" + b + " " + esc(title.length > 30 ? title.slice(0, 28).trim() + "…" : title) + "</text></g>";
  }
  return svg(W, H, g, "Rank on Dec 11 against Dec 14");
}

// 8. Source graph: every source the dossier read for one paper.
function sourceGraph(p, stories) {
  const W = 600, H = 330, cx = 300, cy = 165;
  const nodes = [
    ["arXiv", "listed " + p.listedOn.slice(5).replace("-", "/"), true],
    ["Hugging Face", fmt(p.upvotes) + " upvotes", true],
    ["Papers with Code", p.methods.length + " methods, " + p.tasks.length + " tasks", true],
    ["GitHub", (p.repo || "").replace("https://github.com/", "") + " · " + fmt(p.stars) + " stars", !!p.repo],
    ["Model", p.hfModels[0] || "none", p.hfModels.length > 0],
    ["AI;DR", stories + (stories === 1 ? " story" : " stories"), stories > 0],
    ["X thread", "none found", false],
  ];
  let g = "";
  const pos = nodes.map((nd, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / nodes.length; return { nd, x: cx + 225 * Math.cos(a), y: cy + 128 * Math.sin(a) }; });
  for (const { nd, x, y } of pos) g += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x + '" y2="' + y + '" stroke="' + (nd[2] ? MUTE : BASE) + '" stroke-width="1.5"' + (nd[2] ? "" : ' stroke-dasharray="4 4"') + "/>";
  g += '<rect x="' + (cx - 58) + '" y="' + (cy - 22) + '" width="116" height="44" rx="22" fill="' + INK + '"/><text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" font-size="13.5" font-weight="650" fill="#fff">' + esc(p.title.split(":")[0]) + "</text>";
  for (const { nd, x, y } of pos) { const w = Math.max(nd[0].length * 7.4, nd[1].length * 6.2) + 22; g += '<rect x="' + (x - w / 2) + '" y="' + (y - 21) + '" width="' + w + '" height="42" rx="8" fill="' + (nd[2] ? SURF : "#f5f5f3") + '" stroke="' + (nd[2] ? "#1f1e1d33" : GRID) + '"' + (nd[2] ? "" : ' stroke-dasharray="4 3"') + '/><text x="' + x + '" y="' + (y - 4) + '" text-anchor="middle" font-size="12" font-weight="650" fill="' + (nd[2] ? INK : MUTE) + '">' + esc(nd[0]) + '</text><text x="' + x + '" y="' + (y + 12) + '" text-anchor="middle" font-size="10.5" fill="' + MUTE + '">' + esc(nd[1]) + "</text>"; }
  return svg(W, H, g, "Sources of one paper");
}

function fig(no, name, fit, body, src) {
  return '<figure class="g"><header><span class="no num">' + String(no).padStart(2, "0") + "</span><h2>" + esc(name) + '</h2></header><p class="fit"><b>Fits when</b> ' + esc(fit) + '</p><div class="plot">' + body + '</div><figcaption>' + src + "</figcaption></figure>";
}

export function render(data) {
  const P = data.papers, D = data.decks;
  const sd = D["2612.11222"].en.slides.find((s) => s.section === "method");
  const rb = D["2612.11844"].en.slides.find((s) => s.visual.kind === "bars");
  const ba = D["2612.14777"].en.slides[0];
  const quad = quadrant(Object.values(P), ["2612.17181", "2612.05429", "2612.15631", "2612.11844"]);
  const lin = P["2612.07395"];
  const years = {}; for (const m of lin.methods) if (m.year) (years[m.year] ??= []).push(m.name);
  const yrs = Object.keys(years).sort();
  const cm = D["2612.17181"].en;
  const prev = data.trend["2026-12-11"], now = data.trend["2026-12-14"];
  const slopes = now.filter((t) => prev.some((x) => x.id === t.id)).map((t) => ({ id: t.id, a: prev.find((x) => x.id === t.id).rank, b: t.rank }));
  const fcDeck = D["2612.11463"].en, fc = fcDeck.glossary[2];
  const bars = rb.visual.bars, gsmA = bars.find((b) => b.highlight), gsmP = bars[0];

  const figs = [
    fig(1, "Method pipeline", "the paper is a process: inputs become outputs through named steps, sometimes in parallel.", pipeline(sd.visual), "Seoul Drive Model (2612.11222), deck slide " + (D["2612.11222"].en.slides.indexOf(sd) + 1) + ", " + esc(sd.title) + "."),
    fig(2, "Results against baselines", "the paper reports comparable numbers on one scale, and the claim is that one bar beats another.", resultBars(rb.visual) + '<div class="lg"><span><i style="background:#b9b6ad"></i>Predicted answer</span><span><i style="background:#c99a06"></i>Code actually executed</span></div>', "Coding2Anything (2612.11844), deck slide " + (D["2612.11844"].en.slides.indexOf(rb) + 1) + ". " + esc(rb.visual.bars.find((b) => b.note)?.note || "")),
    fig(3, "Before and after", "the contribution is a change of approach, and the reader needs the old way to see the new one.", '<div class="ba"><div class="side bad"><span class="tag">Before</span><span class="lab">' + esc(ba.visual.left.label) + '</span><b>' + esc(ba.visual.left.big) + "</b><p>" + esc(ba.visual.left.text) + '</p></div><div class="mid" aria-hidden="true">&rarr;</div><div class="side good"><span class="tag">After</span><span class="lab">' + esc(ba.visual.right.label) + "</span><b>" + esc(ba.visual.right.big) + "</b><p>" + esc(ba.visual.right.text) + "</p></div></div>", "Object Anchor (2612.14777), deck slide 1, " + esc(ba.title) + "."),
    fig(4, "Quadrant: attention against adoption", "you want to place many papers at once and the question has two sides, here talk (upvotes) and use (GitHub stars).", quad.svg, quad.n + " papers from the 14-day window with both numbers, Hugging Face API, 2026-12-14. Dashed lines are the medians. Highlighted: today's pick and three others."),
    fig(5, "Lineage timeline", "the paper builds on named earlier methods, and their age tells the reader how new the idea is.", '<ol class="tl">' + yrs.map((y) => '<li><span class="y num">' + y + '</span><span class="dot" style="width:' + (6 + years[y].length * 3) + "px;height:" + (6 + years[y].length * 3) + 'px"></span><span class="ms">' + years[y].map((n) => '<span class="chip">' + esc(n) + "</span>").join("") + "</span></li>").join("") + "</ol>", "MiniMax Sparse Attention 2 (2612.07395): the " + lin.methods.length + " methods Papers with Code links to it, by the year each was introduced."),
    fig(6, "Concept map of key terms", "the paper introduces several terms that depend on each other, and the reader should see which travel together.", conceptMap(cm, "3D Coding"), "3D Coding (2612.17181), the " + cm.glossary.length + " glossary terms of its deck. A thicker line means the two terms share more slides."),
    fig(7, "Trend slope", "the reader asks whether a paper is rising or fading. With a daily score stored this becomes a sparkline per paper.", slope(slopes, P) + '<div class="lg"><span><i style="background:#c99a06"></i>Moved up</span><span><i style="background:#b9b6ad"></i>Held or fell</span></div>', "Unit 2 trend replay, real inputs only: the " + slopes.length + " papers in the top 10 on both Dec 11 and Dec 14."),
    fig(8, "Source graph", "the reader wants to know what the explanation was built from, and what is missing.", sourceGraph(P["2612.05429"], 1), "Vidu S3 (2612.05429): Hugging Face, Papers with Code and GitHub facts fetched 2026-12-14, 1 AI;DR story from the replay. The dashed node is a source the probe looked for and did not find."),
    fig(9, "Flash card stack", "the paper has vocabulary worth keeping, and the reader learns by recalling it, not rereading.", '<div class="fcs"><div class="stack"><div class="c3"></div><div class="c2"></div><div class="c1"><span class="q">What is it?</span><b>' + esc(fc.term) + '</b><span class="from">From slide ' + fc.slide + " &middot; 3 of " + fcDeck.glossary.length + '</span></div></div><div class="back"><b>' + esc(fc.term) + "</b><p>" + esc(fc.short) + '</p><p class="ip"><i>In this paper</i> ' + esc(fc.inPaper) + '</p><div class="btns"><span>Again</span><span class="on">Got it</span></div></div></div>', "CausalViT (2612.11463), deck glossary, term 3 of " + fcDeck.glossary.length + ". Front on the left, back on the right."),
    fig(10, "Number highlight", "one number carries the result and the reader should leave with it.", '<div class="hero"><span class="k">GSM8K accuracy when the generated code is executed</span><span class="v">' + gsmA.value + '%</span><span class="d">+' + (gsmA.value - gsmP.value).toFixed(1) + " points over the predicted answer (" + gsmP.value + '%), same checkpoint</span><div class="meter" title="' + gsmP.value + "% predicted, " + gsmA.value + '% executed"><span class="p" style="width:' + gsmP.value + '%"></span><span class="a" style="width:' + (gsmA.value - gsmP.value) + '%"></span></div></div>', "Coding2Anything (2612.11844), deck slide " + (D["2612.11844"].en.slides.indexOf(rb) + 1) + ". Both numbers appear in the paper's full text."),
  ];
  return {
    title: "Viz gallery · AI;DR papers",
    body: siteHeader() + '<main class="wrap"><div class="intro"><h1>Ten ways to draw a paper</h1><p>Each figure is drawn from real data for a paper from this week, in plain SVG or HTML. Pick the kinds the papers page should use. Not included: a scatter of trend against novelty, because nothing measures novelty yet.</p></div><div class="gal">' + figs.join("") + '</div></main><p class="proto-note">Viz gallery. Colors: one gold highlight (--heat-4) against neutral grey marks; text always in the text inks. Hover a mark for its exact value.</p>',
    css: CSS,
  };
}

const CSS = `
.wrap { max-width: 1280px; margin: 0 auto; padding: 8px 24px 0; }
.intro { margin: 16px 0 22px; max-width: 760px; } .intro h1 { font-size: 30px; font-weight: 750; letter-spacing: -.025em; } .intro p { color: var(--muted-foreground); margin-top: 4px; }
.gal { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; } .g, .plot { min-width: 0; }
.g { border: 1px solid var(--border); border-radius: var(--radius); padding: 18px 20px; display: flex; flex-direction: column; gap: 10px; }
.g header { display: flex; align-items: baseline; gap: 10px; } .g .no { font-size: 12px; background: var(--signal); color: var(--signal-ink); border-radius: 6px; padding: 1px 6px; } .g h2 { font-size: 17px; font-weight: 700; letter-spacing: -.01em; }
.fit { font-size: 13.5px; color: var(--body); } .fit b { font-weight: 650; }
.plot { flex: 1; display: flex; flex-direction: column; justify-content: center; padding: 6px 0; } .plot svg { font-family: var(--sans); display: block; }
figcaption { font-size: 12px; color: var(--muted-foreground); border-top: 1px solid var(--border); padding-top: 8px; }
.lg { display: flex; gap: 16px; font-size: 12px; color: var(--muted-foreground); margin-top: 8px; } .lg i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
.ba { display: grid; grid-template-columns: 1fr 34px 1fr; align-items: stretch; }
.ba .side { border-radius: 10px; padding: 16px; display: flex; flex-direction: column; gap: 4px; } .ba .bad { background: var(--bad-bg); } .ba .good { background: var(--good-bg); }
.ba .tag { font-family: var(--mono); font-size: 10.5px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted-foreground); } .ba .lab { font-size: 12.5px; font-weight: 600; color: var(--muted-foreground); }
.ba b { font-size: 24px; letter-spacing: -.02em; line-height: 1.1; } .ba .bad b { color: var(--bad-ink); } .ba .good b { color: var(--good-ink); } .ba p { font-size: 13px; color: var(--body); }
.ba .mid { display: grid; place-items: center; color: var(--muted-foreground); font-size: 18px; }
.tl { list-style: none; position: relative; padding-left: 4px; }
.tl li { display: grid; grid-template-columns: 44px 26px 1fr; align-items: start; gap: 6px; padding: 5px 0; position: relative; }
.tl li::before { content: ""; position: absolute; left: 61px; top: 0; bottom: 0; width: 1px; background: var(--border); }
.tl .y { font-size: 12px; color: var(--muted-foreground); padding-top: 2px; } .tl .dot { border-radius: 50%; background: var(--heat-4); border: 2px solid #fff; justify-self: center; position: relative; z-index: 1; margin-top: 3px; } .tl li:not(:last-child) .dot { background: #b9b6ad; }
.tl .ms { display: flex; flex-wrap: wrap; gap: 4px; } .tl .chip { font-size: 11.5px; padding: 1px 8px; }
.fcs { display: grid; grid-template-columns: 1fr 1fr; gap: 22px; align-items: center; }
.stack { position: relative; height: 190px; } .stack > div { position: absolute; inset: 0 12px 12px 0; border-radius: 12px; border: 1px solid var(--input); background: #fff; }
.stack .c3 { transform: translate(12px, 12px) rotate(3deg); background: var(--muted); } .stack .c2 { transform: translate(6px, 6px) rotate(1.5deg); }
.stack .c1 { padding: 16px; display: flex; flex-direction: column; gap: 6px; box-shadow: 0 2px 6px #0000000d; } .c1 .q, .c1 .from { font-size: 12px; color: var(--muted-foreground); } .c1 b { font-size: 20px; letter-spacing: -.015em; line-height: 1.2; flex: 1; }
.fcs .back { background: var(--primary); color: #fff; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; } .fcs .back .ip { color: #c9c7bf; font-size: 12px; } .fcs .back .ip i { font-style: normal; font-weight: 600; color: #fff; }
.btns { display: flex; gap: 8px; margin-top: 4px; } .btns span { flex: 1; text-align: center; border-radius: 999px; padding: 8px; font-weight: 600; font-size: 13px; background: #ffffff1f; } .btns .on { background: var(--signal); color: var(--signal-ink); }
.hero { display: flex; flex-direction: column; gap: 6px; padding: 8px 4px; } .hero .k { font-size: 13px; color: var(--muted-foreground); } .hero .v { font-size: 64px; font-weight: 700; letter-spacing: -.03em; line-height: 1; } .hero .d { font-size: 14px; color: var(--body); }
.meter { display: flex; gap: 2px; height: 8px; background: var(--muted); border-radius: 4px; margin-top: 10px; } .meter span { height: 8px; border-radius: 4px; } .meter .p { background: #b9b6ad; } .meter .a { background: var(--heat-4); }
@media (max-width: 900px) { .plot { overflow-x: auto; display: block; } .plot svg { min-width: 540px; } .wrap { padding: 4px 14px 0; } .gal { grid-template-columns: minmax(0, 1fr); } .g { padding: 14px; } .ba { grid-template-columns: 1fr; } .ba .mid { transform: rotate(90deg); height: 30px; } .fcs { grid-template-columns: 1fr; } }
`;
