import { esc, rich, plain, visual, siteHeader, fmt, longDate, shortDate, sectionName } from "./kit.mjs";

export const why = (s) => s.split(", ").map((t) => {
  const [n, k] = [t.split(" ")[0], t.split(" ").slice(1).join(" ")];
  if (k === "hf_rank") return "#" + n + " on Hugging Face trending";
  if (k === "stories") return n === "1" ? "in 1 AI;DR story" : "in " + n + " AI;DR stories";
  if (k === "models") return n + (n === "1" ? " linked model" : " linked models");
  return n + " " + k;
}).join(" · ");

export function render(data) {
  const pick = data.picks[0];
  const deck = data.decks[pick.id].en;
  const meta = data.papers[pick.id];
  const trend = data.trend["2026-12-14"];
  const earlier = data.picks.slice(1);
  const models = Object.values(data.papers).filter((p) => p.hfModels.length && trend.some((t) => t.id === p.id) || p.hfModels.length && data.decks[p.id]).slice(0, 5);

  const strip = deck.slides.map((s, i) => '<article class="slide"><div class="sn"><span class="num">' + (i + 1) + "/" + deck.slides.length + "</span> " + esc(sectionName[s.section]) + "</div><h4>" + esc(s.title) + '</h4><div class="sv">' + visual(s.visual, { mini: true }) + '</div><p class="idea">' + rich(s.idea) + "</p></article>").join("");

  const body = deck.slides.slice(1, 4).map((s) => "<p><b>" + esc(s.title) + ".</b> " + rich(s.lede) + "</p>").join("");

  const hero = '<section class="hero"><div class="kick">Paper of the day</div><h1>' + esc(pick.title) + '</h1><p class="dek">' + esc(pick.tldrEn) + '</p><p class="by">' + esc(meta.authors.slice(0, 3).join(", ")) + (meta.authorCount > 3 ? " and " + (meta.authorCount - 3) + " more" : "") + " · " + esc(meta.org || "") + ' · <a href="#">arXiv ' + esc(pick.id) + "</a> · " + fmt(meta.upvotes) + ' upvotes</p><figure class="fig">' + visual(deck.slides[0].visual) + '</figure><div class="cols">' + body + '</div><section class="deck"><h2>Read it in ' + deck.slides.length + ' slides</h2><div class="strip">' + strip + "</div></section></section>";

  const side = '<aside class="rail"><h2>Trending this fortnight</h2><ol class="trend">' + trend.map((t) => { const p = data.papers[t.id] || {}; return '<li><span class="rk">' + t.rank + '</span><div><a href="#">' + esc(p.title || t.title) + '</a><span class="why">' + esc(why(t.why)) + "</span>" + (p.org ? '<span class="org">' + esc(p.org) + "</span>" : "") + "</div></li>"; }).join("") + '</ol><h2>Models with a paper</h2><ul class="models">' + models.map((p) => '<li><b>' + esc(p.hfModels[0]) + "</b>" + (p.hfModels.length > 1 ? ' <span class="num">+' + (p.hfModels.length - 1) + "</span>" : "") + "<span>" + esc(p.title.split(":")[0]) + "</span></li>").join("") + "</ul></aside>";

  const prev = '<section class="earlier"><h2>Earlier picks</h2><div class="three">' + earlier.map((e) => { const d = data.decks[e.id]?.en; return '<article><div class="date">' + esc(longDate(e.date)) + "</div><h3>" + esc(e.title) + "</h3>" + (d ? '<div class="sv">' + visual(d.slides[0].visual, { mini: true }) + "</div>" : "") + "<p>" + esc(e.tldrEn) + '</p><a class="more" href="#">' + (d ? d.slides.length + " slides" : "Read") + " &rarr;</a></article>"; }).join("") + "</div></section>";

  return {
    title: "A. Front page · AI;DR papers",
    skin: "newspaper",
    body: siteHeader() + '<main class="paper"><div class="mast"><div class="rule3"></div><h1 class="np-masthead">The Papers</h1><div class="dateline"><span>' + esc(longDate(pick.date)) + "</span><span>Research desk of AI;DR</span><span>612 papers in the 14-day window</span></div></div>" + '<div class="front">' + hero + side + "</div>" + prev + '</main><p class="proto-note">Prototype A. Real data from 2026-12-14: the live pick, its generated deck, the unit 2 trend replay and Papers with Code model links.</p>',
    css: CSS,
  };
}

const CSS = String.raw`
html[data-skin="newspaper"] { --background: #f4efe4; --card: #f4efe4; --foreground: #141210; --body: #2b2620; --muted: #e9e2d3; --muted-foreground: #4a453d; --border: #14121033; --accent: #8b1a1a; --brand-soft: #efe3bd; }
body { font-family: var(--serif); font-size: 17px; }
.site { font-family: var(--sans); }
.paper { max-width: 1180px; margin: 0 auto; padding: 0 24px; }
.mast { text-align: center; padding-top: 8px; }
.rule3 { border-top: 3px solid var(--foreground); border-bottom: 1px solid var(--foreground); height: 6px; }
.np-masthead { font-family: var(--display); font-weight: 900; font-size: 68px; line-height: 1; letter-spacing: -.01em; padding: 18px 0 14px; }
.dateline { display: flex; justify-content: space-between; border-top: 1px solid var(--foreground); border-bottom: 3px double var(--foreground); padding: 7px 2px; font-family: var(--sans); font-size: 12px; font-variant: small-caps; letter-spacing: .06em; color: var(--muted-foreground); }
.front > * { min-width: 0; }
.front { display: grid; grid-template-columns: minmax(0, 1fr) 330px; gap: 36px; padding: 26px 0 30px; border-bottom: 1px solid var(--foreground); }
.kick { font-family: var(--sans); font-size: 12px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--accent); }
.hero h1 { font-family: var(--display); font-weight: 800; font-size: 46px; line-height: 1.06; letter-spacing: -.015em; margin: 8px 0 12px; text-wrap: balance; }
.dek { font-size: 21px; line-height: 1.4; color: var(--body); font-style: italic; text-wrap: pretty; }
.by { font-family: var(--sans); font-size: 13px; color: var(--muted-foreground); margin: 12px 0 20px; } .by a { text-decoration: underline; text-underline-offset: 3px; }
.fig { border-top: 1px solid var(--foreground); border-bottom: 1px solid var(--border); padding: 16px 0; font-family: var(--sans); }
.fig .vz-side { background: #fbf8f1; } .fig .vz-side .big { font-size: 26px; }
.cols { column-count: 2; column-gap: 28px; column-rule: 1px solid var(--border); margin-top: 18px; text-align: justify; hyphens: auto; line-height: 1.55; }
.cols p { margin-bottom: 12px; break-inside: avoid-column; } 
.rail { border-left: 1px solid var(--border); padding-left: 26px; }
.rail h2, .deck h2, .earlier h2 { font-family: var(--display); font-variant: small-caps; letter-spacing: .05em; font-size: 20px; border-bottom: 2px solid var(--foreground); padding-bottom: 4px; margin-bottom: 10px; }
.trend { list-style: none; } .trend li { display: grid; grid-template-columns: 30px 1fr; gap: 6px; padding: 9px 0; border-bottom: 1px solid var(--border); }
.trend .rk { font-family: var(--display); font-weight: 800; font-size: 24px; line-height: 1; color: var(--accent); }
.trend a { font-weight: 600; line-height: 1.3; display: block; font-size: 15.5px; }
.trend .why, .trend .org { display: block; font-family: var(--sans); font-size: 12px; color: var(--muted-foreground); margin-top: 3px; } .trend .org { font-variant: small-caps; letter-spacing: .04em; margin-top: 1px; }
.models { list-style: none; font-family: var(--sans); font-size: 13px; margin-bottom: 10px; } .models li { padding: 7px 0; border-bottom: 1px solid var(--border); } .models b { font-weight: 600; } .models span:last-child { display: block; color: var(--muted-foreground); font-size: 12px; }
.rail h2 + .trend + h2 { margin-top: 22px; }
.deck { padding: 22px 0 0; margin-top: 8px; }
.strip { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px 0; }
.slide { padding: 2px 16px 4px; border-left: 1px solid var(--border); display: flex; flex-direction: column; gap: 8px; font-family: var(--sans); } .slide:nth-child(3n+1) { border-left: 0; padding-left: 0; }
.sn { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--accent); } .sn .num { color: var(--muted-foreground); font-weight: 500; }
.slide h4 { font-family: var(--display); font-size: 18px; line-height: 1.15; font-weight: 700; }
.sv .vz-side, .sv .vz-node, .sv .vz-row { background: #fbf8f1; }
.idea { font-size: 13px; line-height: 1.45; color: var(--body); }
.earlier { padding: 26px 0 10px; }
.three { display: grid; grid-template-columns: repeat(3, 1fr); } .three article { padding: 0 22px; border-left: 1px solid var(--border); display: flex; flex-direction: column; gap: 9px; } .three article:first-child { border-left: 0; padding-left: 0; }
.three .date { font-family: var(--sans); font-size: 11.5px; font-variant: small-caps; letter-spacing: .06em; color: var(--muted-foreground); }
.three h3 { font-family: var(--display); font-size: 22px; line-height: 1.15; font-weight: 700; } .three p { font-size: 15px; line-height: 1.5; color: var(--body); }
.more { font-family: var(--sans); font-size: 13px; font-weight: 600; color: var(--accent); }
.proto-note { font-family: var(--sans); }
@media (max-width: 900px) {
  .paper { padding: 0 16px; } .np-masthead { font-size: 44px; } .dateline span:nth-child(2) { display: none; }
  .front { grid-template-columns: minmax(0, 1fr); } .rail { border-left: 0; padding-left: 0; }
  .hero h1 { font-size: 32px; } .dek { font-size: 18px; } .cols { column-count: 1; }
  .fig .vz-compare { grid-template-columns: 1fr; }
  .strip { display: grid; grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 78%; overflow-x: auto; } .slide:nth-child(3n+1) { border-left: 1px solid var(--border); padding-left: 16px; } .slide:first-child { border-left: 0; padding-left: 0; } .three { grid-template-columns: 1fr; gap: 22px; } .three article { border-left: 0; padding: 0 0 18px; border-bottom: 1px solid var(--border); }
}
`;
