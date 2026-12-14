import { esc, siteHeader, fmt, shortDate, heroSlide, visual } from "./kit.mjs";
import { why } from "./a.mjs";

// Score parts before decay (unit 2 replay). Categorical slots 1-4 of the dataviz reference palette, validated adjacent in light mode.
const PARTS = [["upv", "Upvotes", "#257de0"], ["story", "AI;DR stories", "#f47230"], ["model", "Linked models", "#00b894"], ["rank", "HF trending rank", "#f2a600"]];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function composition(t, max) {
  const total = PARTS.reduce((s, [k]) => s + (t.terms[k] || 0), 0);
  const tip = PARTS.filter(([k]) => t.terms[k]).map(([k, l]) => l + " " + t.terms[k].toFixed(2)).join(", ") + "; x " + t.decay + " for age " + t.age + " d = " + t.score;
  return '<div class="comp" title="' + esc(tip) + '"><div class="segs" style="width:' + ((total / max) * 100).toFixed(1) + '%">' + PARTS.filter(([k]) => t.terms[k] > 0).map(([k, , c]) => '<span style="flex:' + t.terms[k] + ";background:" + c + '"></span>').join("") + '</div></div>';
}

function badges(p, hasDeck) {
  const b = [];
  b.push('<span class="b">HF <span class="num">' + fmt(p.upvotes) + "</span></span>");
  if (p.repo) b.push('<span class="b">Code <span class="num">&#9733; ' + fmt(p.stars) + "</span></span>");
  if (p.hfModels?.length) b.push('<span class="b strong">' + p.hfModels.length + (p.hfModels.length === 1 ? " model" : " models") + "</span>");
  if (p.x) b.push('<span class="b">X ' + esc(p.x.role) + "</span>");
  if (p.hasVideo) b.push('<span class="b">Video</span>');
  if (hasDeck) b.push('<span class="b deck">Deck</span>');
  return '<div class="badges">' + b.join("") + "</div>";
}

export function render(data) {
  const today = data.trend["2026-12-14"], prev = data.trend["2026-12-11"];
  const maxRaw = Math.max(...today.map((t) => PARTS.reduce((s, [k]) => s + (t.terms[k] || 0), 0)));
  const ranked = today.map((t) => ({ t, p: data.papers[t.id] || { title: t.title, methods: [], tasks: [], hfModels: [] } }));
  const extra = Object.keys(data.decks).filter((id) => !today.some((t) => t.id === id) && data.decks[id].en).map((id) => ({ p: data.papers[id] })).sort((a, b) => b.p.upvotes - a.p.upvotes);
  const all = [...ranked, ...extra];
  const count = {};
  for (const r of all) for (const k of r.p.tasks.slice(0, 4)) count[k] = (count[k] || 0) + 1;
  const techs = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 7);

  const row = (r, i) => {
    const { t, p } = r; const tags = p.tasks.slice(0, 4).map((k) => "t-" + slug(k)).join(" ");
    const was = t ? prev.find((x) => x.id === t.id) : null;
    const move = !t ? "" : !was ? '<span class="mv new">new</span>' : was.rank > t.rank ? '<span class="mv up">&#9650; ' + (was.rank - t.rank) + "</span>" : was.rank < t.rank ? '<span class="mv down">&#9660; ' + (t.rank - was.rank) + "</span>" : '<span class="mv">=</span>';
    return '<li class="r ' + tags + '"><div class="rk"><span class="num">' + (t ? t.rank : "&middot;") + "</span>" + move + '</div><div class="pp"><a href="#">' + esc(p.title) + '</a><span class="sub">' + esc(p.org || "") + " &middot; listed " + esc(shortDate(p.listedOn)) + (t ? " &middot; " + esc(why(t.why)) : "") + '</span><div class="chips">' + p.tasks.slice(0, 3).map((k) => '<span class="chip">' + esc(k) + "</span>").join("") + "</div></div>" + '<div class="sc">' + (t ? '<span class="num s">' + t.score.toFixed(2) + "</span>" + composition(t, maxRaw) : '<span class="na">not in top 10</span>') + "</div>" + badges(p, !!data.decks[p.id]?.en) + "</li>";
  };

  const radios = '<input type="radio" name="tech" id="t-all" checked>' + techs.map(([k]) => '<input type="radio" name="tech" id="f-' + slug(k) + '">').join("");
  const labels = '<div class="filters" role="radiogroup" aria-label="Technique"><span class="fl">Technique</span><label for="t-all">All <span class="num">' + all.length + "</span></label>" + techs.map(([k, n]) => '<label for="f-' + slug(k) + '">' + esc(k) + ' <span class="num">' + n + "</span></label>").join("") + "</div>";
  const filterCss = techs.map(([k]) => "#f-" + slug(k) + ":checked ~ .main .r:not(.t-" + slug(k) + "){display:none} #f-" + slug(k) + ':checked ~ .filters label[for="f-' + slug(k) + '"]').join(",") + "";
  const onCss = ['#t-all:checked ~ .filters label[for="t-all"]', ...techs.map(([k]) => "#f-" + slug(k) + ':checked ~ .filters label[for="f-' + slug(k) + '"]')].join(",") + "{background:var(--primary);color:var(--primary-foreground);border-color:var(--primary)}";
  const hideCss = techs.map(([k]) => "#f-" + slug(k) + ":checked ~ .main .r:not(.t-" + slug(k) + ")").join(",") + "{display:none}";

  const maxT = techs[0][1];
  const rail = '<aside class="side"><section><h3>Techniques this fortnight</h3><p class="note">Papers with Code tasks across the ' + all.length + ' papers here.</p><ul class="tb">' + techs.map(([k, n]) => '<li title="' + esc(k + ": " + n + " papers") + '"><span class="l">' + esc(k) + '</span><span class="t"><span style="width:' + ((n / maxT) * 100).toFixed(0) + '%"></span></span><span class="num">' + n + "</span></li>").join("") + '</ul></section><section><h3>New models with a paper</h3><ul class="ml">' + all.filter((r) => r.p.hfModels?.length).slice(0, 6).map((r) => '<li><b>' + esc(r.p.hfModels[0]) + "</b>" + (r.p.hfModels.length > 1 ? ' <span class="num">+' + (r.p.hfModels.length - 1) + "</span>" : "") + "<span>" + esc(r.p.title.split(":")[0]) + "</span></li>").join("") + '</ul></section><section><h3>How the score works</h3><p class="note">Upvotes, AI;DR stories, linked models and Hugging Face trending rank add up, then halve every 7 days. Stars, X likes and techniques join once unit 3 stores them.</p></section></aside>';

  const stats = '<div class="stats"><div><span class="k">In the window</span><span class="v">612</span><span class="d">papers listed in the last 14 days</span></div><div><span class="k">With code</span><span class="v">' + all.filter((r) => r.p.repo).length + "/" + all.length + '</span><span class="d">of the papers below link a repo</span></div><div><span class="k">Linked models</span><span class="v">' + all.filter((r) => r.p.hfModels?.length).length + '</span><span class="d">papers with a Hugging Face model</span></div><div><span class="k">Explained</span><span class="v">' + Object.keys(data.decks).length + '</span><span class="d">papers with a slide deck</span></div></div>';

  const legend = '<div class="legend"><span class="lt">Score parts, before age decay</span>' + PARTS.map(([, l, c]) => '<span><i style="background:' + c + '"></i>' + esc(l) + "</span>").join("") + "</div>";

  return {
    title: "C. Research radar · AI;DR papers",
    body: siteHeader() + '<div class="wrap"><div class="head"><div><h1>Paper radar</h1><p>The papers people are discussing, ranked by trend score over 14 days. Filter by technique.</p></div><span class="search2">Search titles, authors, techniques <kbd>/</kbd></span></div>' + stats + radios + labels + '<div class="main"><section class="list">' + legend + '<ol class="rows">' + ranked.map(row).join("") + '</ol><h2 class="more-h">Also explained, outside the top 10</h2><ol class="rows">' + extra.map(row).join("") + "</ol></section>" + rail + '</div></div><p class="proto-note">Prototype C. Real data: unit 2 trend replay for 2026-12-14 against 2026-12-11 (real inputs only), Hugging Face and Papers with Code facts fetched 2026-12-14. The technique filter is CSS radio buttons, so it works with no script.</p>',
    css: CSS + onCss + hideCss,
  };
}

const CSS = `
.wrap { max-width: 1240px; margin: 0 auto; padding: 8px 24px 0; }
.head { display: flex; justify-content: space-between; align-items: end; gap: 24px; margin: 16px 0 18px; }
.head h1 { font-size: 30px; font-weight: 750; letter-spacing: -.025em; } .head p { color: var(--muted-foreground); }
.search2 { border: 1px solid var(--input); border-radius: 8px; padding: 8px 12px; width: 340px; color: var(--muted-foreground); font-size: 13.5px; display: flex; justify-content: space-between; } kbd { font-family: var(--mono); font-size: 11px; border: 1px solid var(--border); border-radius: 4px; padding: 0 5px; }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: var(--border); border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; margin-bottom: 16px; }
.stats > div { background: var(--card); padding: 12px 16px; display: flex; flex-direction: column; }
.stats .k { font-size: 12px; color: var(--muted-foreground); } .stats .v { font-size: 26px; font-weight: 650; letter-spacing: -.02em; } .stats .d { font-size: 12px; color: var(--muted-foreground); }
input[name=tech] { position: absolute; opacity: 0; pointer-events: none; }
.filters { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 14px; }
.fl { font-size: 12px; color: var(--muted-foreground); margin-right: 4px; }
.filters label { border: 1px solid var(--border); border-radius: 999px; padding: 4px 11px; font-size: 12.5px; cursor: pointer; background: var(--card); }
.filters label .num { color: inherit; opacity: .6; font-size: 11px; }
.main { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 28px; }
.legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: var(--muted-foreground); padding: 0 0 8px; border-bottom: 1px solid var(--foreground); }
.legend .lt { color: var(--foreground); font-weight: 600; } .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
.rows { list-style: none; }
.r { display: grid; grid-template-columns: 54px minmax(0, 1fr) 190px 190px; gap: 16px; align-items: start; padding: 12px 0; border-bottom: 1px solid var(--border); }
.rk { display: flex; flex-direction: column; gap: 2px; } .rk .num { font-size: 20px; font-weight: 600; line-height: 1; }
.mv { font-family: var(--mono); font-size: 11px; color: var(--muted-foreground); } .mv.up { color: #166534; } .mv.down { color: #991b1b; } .mv.new { color: var(--accent); font-weight: 600; }
.pp a { font-weight: 600; font-size: 15px; line-height: 1.3; display: block; } .pp a:hover { color: var(--accent); }
.sub { display: block; font-size: 12.5px; color: var(--muted-foreground); margin: 3px 0 6px; }
.chips { display: flex; gap: 5px; flex-wrap: wrap; } .chips .chip { font-size: 11px; padding: 1px 8px; }
.sc { display: flex; flex-direction: column; gap: 6px; padding-top: 2px; } .sc .s { font-size: 14px; font-weight: 600; } .na { font-size: 12px; color: var(--muted-foreground); }
.comp { height: 8px; } .segs { display: flex; gap: 2px; height: 8px; } .segs span { border-radius: 4px; min-width: 3px; }
.badges { display: flex; flex-wrap: wrap; gap: 4px; align-content: start; }
.b { font-size: 11.5px; border-radius: 6px; padding: 2px 7px; background: var(--muted); color: var(--body); white-space: nowrap; } .b .num { font-size: 11px; } .b.strong { background: var(--primary); color: var(--primary-foreground); } .b.deck { background: var(--signal); color: var(--signal-ink); font-weight: 600; }
.more-h { font-size: 14px; font-weight: 650; margin: 26px 0 0; padding-bottom: 8px; border-bottom: 1px solid var(--foreground); }
.side { display: flex; flex-direction: column; gap: 24px; } .side h3 { font-size: 13.5px; font-weight: 650; margin-bottom: 4px; } .note { font-size: 12.5px; color: var(--muted-foreground); line-height: 1.45; margin-bottom: 8px; }
.tb { list-style: none; display: flex; flex-direction: column; gap: 7px; } .tb li { display: grid; grid-template-columns: 1fr 70px 22px; gap: 8px; align-items: center; font-size: 12.5px; }
.tb .t { height: 8px; } .tb .t span { display: block; height: 8px; background: var(--foreground); border-radius: 0 4px 4px 0; } .tb .num { text-align: right; font-size: 12px; }
.ml { list-style: none; font-size: 12.5px; } .ml li { padding: 6px 0; border-bottom: 1px solid var(--border); } .ml span:last-child { display: block; color: var(--muted-foreground); font-size: 12px; }
@media (max-width: 900px) {
  .wrap { padding: 4px 16px 0; } .head { flex-direction: column; align-items: stretch; } .search2 { width: auto; }
  .stats { grid-template-columns: 1fr 1fr; } .main { grid-template-columns: 1fr; }
  .filters { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; } .filters label { white-space: nowrap; }
  .r { grid-template-columns: 38px minmax(0, 1fr); gap: 6px 10px; } .sc, .badges { grid-column: 2; } .sc { flex-direction: row; align-items: center; } .comp { flex: 1; }
}
`;
