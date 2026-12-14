// Shared helpers for the papers redesign prototypes. Pure string builders, run by build.mjs.
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const rich = (rt) => (Array.isArray(rt) ? rt : [{ text: String(rt ?? "") }]).map((p) => (p.term ? '<span class="term" title="' + esc(p.term) + '">' + esc(p.text) + "</span>" : esc(p.text))).join("");
export const plain = (rt) => (Array.isArray(rt) ? rt.map((p) => p.text).join("") : String(rt ?? ""));
export const fmt = (n) => (n == null ? "–" : n >= 10000 ? (n / 1000).toFixed(0) + "K" : n >= 1000 ? (n / 1000).toFixed(1) + "K" : String(n));
export const shortDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const longDate = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

const tone = (t) => (t && t !== "plain" ? " " + t : "");

/** One deck Visual as HTML boxes. mini drops the detail text for thumbnails. */
export function visual(v, { mini = false, caption = true, narrow = false } = {}) {
  let inner = "";
  if (v.kind === "compare") {
    const side = (s) => '<div class="vz-side' + tone(s.tone) + '"><span class="lab">' + esc(s.label) + "</span>" + (s.big ? '<span class="big">' + esc(s.big) + "</span>" : "") + "<span>" + esc(s.text) + "</span></div>";
    inner = '<div class="vz-compare">' + side(v.left) + side(v.right) + "</div>";
  } else if (v.kind === "flow") {
    const col = (mini || narrow) && v.stages.length > 3;
    inner = '<div class="vz-flow' + (col ? " col" : "") + '">' + v.stages.map((st) => '<div class="vz-stage">' + st.map((n) => '<div class="vz-node' + tone(n.tone) + '"><b>' + esc(n.label) + "</b>" + (n.detail ? "<span>" + esc(n.detail) + "</span>" : "") + "</div>").join("") + "</div>").join('<div class="vz-arrow" aria-hidden="true">' + (col ? "&darr;" : "&rarr;") + "</div>") + "</div>";
  } else if (v.kind === "rows") {
    inner = '<div class="vz-rows">' + v.rows.map((r) => '<div class="vz-row' + tone(r.tone) + '"><span class="tag">' + esc(r.tag) + "</span><span>" + esc(r.text) + "</span></div>").join("") + (v.footer ? '<div class="vz-foot">' + esc(v.footer.text) + "</div>" : "") + "</div>";
  } else if (v.kind === "bars") {
    inner = '<div class="vz-bars">' + v.bars.map((b) => '<div class="vz-bar' + (b.highlight ? " hi" : "") + '" title="' + esc(b.label + ": " + b.value + " " + v.unit) + '"><span class="l">' + esc(b.label) + '</span><span class="t"><span class="f" style="width:' + Math.max(1, (b.value / v.max) * 100).toFixed(1) + '%"></span></span><span class="v">' + esc(b.value) + esc(v.unit === "%" ? "%" : "") + "</span>" + (b.note ? '<span class="n">' + esc(b.note) + "</span>" : "") + "</div>").join("") + "</div>";
  } else if (v.kind === "grid") {
    const fill = { on: "#d9d6cc", off: "var(--muted)", hot: "var(--signal)" };
    inner = '<div class="vz-grid" style="grid-template-columns:repeat(' + v.cols + ',minmax(0,' + (mini ? 22 : 40) + 'px))">' + v.cells.map((c) => '<span class="vz-cell ' + c + '"></span>').join("") + "</div>" + (mini ? "" : '<div class="vz-legend">' + v.legend.map((l) => '<span><i style="background:' + fill[l.state] + '"></i>' + esc(l.label) + "</span>").join("") + "</div>");
  }
  return '<div class="vz vz-k-' + v.kind + (mini ? " mini" : "") + '">' + inner + (caption && !mini && v.caption ? '<p class="vz-cap">' + esc(v.caption) + "</p>" : "") + "</div>";
}

/** The slide whose visual leads a card: a result chart first, then a grid, then the big picture. */
export function heroSlide(deck) {
  const by = (k) => deck.slides.find((s) => s.visual.kind === k);
  return by("bars") || deck.slides.find((s) => s.section === "method" && s.visual.kind === "flow") || by("grid") || deck.slides[0];
}

export const sectionName = { "big-picture": "Big picture", problem: "Problem", method: "Method", trick: "The trick", result: "Result", limits: "Limits", use: "Use it" };

export function siteHeader(active = "Papers") {
  const items = ["Today", "Weeks", "Calendar", "Models", "Papers"];
  return '<header class="site"><a class="logo" href="#"><i>;</i>AI;DR</a><nav>' + items.map((i) => '<a href="#"' + (i === active ? ' class="on"' : "") + ">" + i + "</a>").join("") + '</nav><span class="sp"></span><span class="search">Search papers</span><span class="lang"><span>VI</span><span class="on">EN</span></span></header>';
}

/** Small SVG line of a numeric series; null points are gaps. Last point gets a dot. */
export function sparkline(values, { w = 96, h = 26, max = null, label = "" } = {}) {
  const pts = values.map((v, i) => [i, v]).filter((p) => p[1] != null);
  if (!pts.length) return "";
  const hi = max ?? Math.max(...pts.map((p) => p[1]));
  const x = (i) => 4 + (i * (w - 8)) / Math.max(1, values.length - 1);
  const y = (v) => h - 4 - (v / hi) * (h - 8);
  const d = pts.map((p, k) => (k ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join(" ");
  const last = pts[pts.length - 1];
  return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title><line x1="0" x2="' + w + '" y1="' + (h - 4) + '" y2="' + (h - 4) + '" stroke="var(--border)" stroke-width="1"/>' + (pts.length > 1 ? '<path d="' + d + '" fill="none" stroke="var(--foreground)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' : "") + '<circle cx="' + x(last[0]) + '" cy="' + y(last[1]) + '" r="4" fill="var(--heat-4)" stroke="var(--background)" stroke-width="2"/></svg>';
}

/** Page shell. css is the page's own stylesheet, inlined after the shared one. */
export function page({ title, css, body, base, skin = "" }) {
  return '<!doctype html>\n<html lang="en"' + (skin ? ' data-skin="' + skin + '"' : "") + '>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + esc(title) + "</title>\n<style>" + base + "\n" + css + "</style>\n</head>\n<body>\n" + body + "\n</body>\n</html>\n";
}
