import { esc, rich, plain, visual, heroSlide, siteHeader, fmt, shortDate, sectionName } from "./kit.mjs";

function slideCard(s, i, n) {
  return '<article class="sl"><div class="slh"><span class="no num">' + (i + 1) + " / " + n + '</span><span class="sec">' + esc(sectionName[s.section]) + "</span></div><h3>" + esc(s.title) + '</h3><p class="lede">' + rich(s.lede) + '</p><div class="slv">' + visual(s.visual, { narrow: true }) + '</div><p class="idea"><b>The idea</b>' + rich(s.idea) + '</p><p class="take"><b>' + (s.takeaway.kind === "use" ? "Use it" : "Why it matters") + "</b>" + rich(s.takeaway.text) + "</p></article>";
}

function flashcards(deck, id, flipFirst) {
  return '<div class="cards">' + deck.glossary.map((g, i) => '<label class="fc"><input type="checkbox"' + (flipFirst && i === 1 ? " checked" : "") + ' aria-label="Flip ' + esc(g.term) + '"><span class="face front"><span class="q">What is it?</span><b>' + esc(g.term) + '</b><span class="from">From slide ' + g.slide + '</span></span><span class="face back"><b>' + esc(g.term) + "</b><span>" + esc(g.short) + '</span><span class="ip"><i>In this paper</i> ' + esc(g.inPaper) + "</span></span></label>").join("") + "</div>";
}

export function render(data) {
  const pick = data.picks[0];
  const ids = Object.keys(data.decks).filter((id) => data.decks[id].en && id !== pick.id)
    .sort((a, b) => (data.papers[b]?.upvotes ?? 0) - (data.papers[a]?.upvotes ?? 0));
  const fd = data.decks[pick.id].en;
  const fm = data.papers[pick.id];
  const fh = heroSlide(fd);

  const feature = '<details class="feature" open><summary><div class="fv">' + visual(fh.visual) + '</div><div class="ft"><span class="pill">Paper of the day</span><span class="date">' + esc(shortDate(pick.date)) + "</span><h2>" + esc(pick.title) + '</h2><p class="big-idea">' + rich(fh.idea) + '</p><div class="meta"><span class="chip">' + esc(fm.org) + '</span><span class="chip">' + fmt(fm.upvotes) + ' upvotes</span><span class="chip">' + fd.slides.length + ' slides</span><span class="chip">' + fd.glossary.length + ' terms</span></div><span class="toggle"><span class="o">Read the slides</span><span class="c">Close</span></span></div></summary>' +
    '<div class="open"><div class="rail-h"><h3 class="h">The slides</h3><span class="hint">Swipe or use the arrow keys</span></div><div class="track">' + fd.slides.map((s, i) => slideCard(s, i, fd.slides.length)).join("") + '</div><div class="rail-h"><h3 class="h">Flash cards</h3><span class="hint">Tap a card to flip it. ' + fd.glossary.length + " terms from this paper.</span></div>" + flashcards(fd, pick.id, true) + "</div></details>";

  const cards = ids.map((id) => {
    const d = data.decks[id].en, p = data.papers[id] || {}, h = heroSlide(d);
    return '<details class="card"><summary><div class="cv">' + visual(h.visual, { caption: false, narrow: true }) + '</div><div class="ct"><span class="sec">' + esc(sectionName[h.section]) + " · " + esc(h.title) + "</span><h3>" + esc(p.title) + '</h3><p class="idea2">' + rich(h.idea) + '</p><div class="meta"><span>' + esc(p.org || "") + '</span><span class="num">' + fmt(p.upvotes) + " upvotes</span><span>" + d.slides.length + " slides</span></div></div></summary><div class=\"open\"><div class=\"track\">" + d.slides.map((s, i) => slideCard(s, i, d.slides.length)).join("") + "</div>" + flashcards(d, id, false) + "</div></details>";
  }).join("");

  return {
    title: "B. Visual first · AI;DR papers",
    body: siteHeader() + '<main class="wrap"><div class="intro"><h1>Papers</h1><p>Every paper opens with its diagram. Open one for the slides and flash cards.</p><div class="tabs" role="tablist"><span class="on">Trending</span><span>New</span><span>Paper of the day</span></div></div>' + feature + '<h2 class="grid-h">Explained this week <span class="num">' + ids.length + '</span></h2><div class="grid">' + cards + '</div></main><p class="proto-note">Prototype B. Real data: decks generated from full text for ' + (ids.length + 1) + ' papers (fulltext-results.md), Hugging Face upvotes and organizations from 2026-12-14. Cards open with no script (details and summary).</p>',
    css: CSS,
  };
}

const CSS = `
.wrap { max-width: 1180px; margin: 0 auto; padding: 8px 24px 0; }
.intro { display: grid; grid-template-columns: 1fr auto; align-items: end; gap: 6px 24px; margin: 18px 0 22px; }
.intro h1 { font-size: 34px; font-weight: 750; letter-spacing: -.025em; line-height: 1.1; }
.intro p { grid-column: 1; color: var(--muted-foreground); font-size: 15px; }
.tabs { grid-column: 2; grid-row: 1 / 3; display: flex; background: var(--muted); border-radius: 999px; padding: 3px; font-size: 13px; }
.tabs span { padding: 5px 14px; border-radius: 999px; color: var(--muted-foreground); } .tabs .on { background: var(--background); color: var(--foreground); font-weight: 600; box-shadow: 0 1px 2px #0000000f; }
details > summary { list-style: none; cursor: pointer; } details > summary::-webkit-details-marker { display: none; }
.feature { border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); margin-bottom: 36px; }
.feature > summary { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); }
.fv { background: var(--muted); padding: 28px; border-radius: var(--radius) 0 0 var(--radius); display: flex; flex-direction: column; justify-content: center; }
.feature[open] .fv { border-radius: var(--radius) 0 0 0; }
.fv .vz-node { padding: 12px; } .fv .vz-node b { font-size: 14px; }
.ft { padding: 28px 30px; display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.ft .date { font-family: var(--mono); font-size: 12px; color: var(--muted-foreground); }
.ft .pill { margin-bottom: -4px; }
.ft h2 { font-size: 26px; font-weight: 750; letter-spacing: -.02em; line-height: 1.15; text-wrap: balance; }
.big-idea { font-size: 17px; line-height: 1.45; color: var(--body); text-wrap: pretty; }
.meta { display: flex; flex-wrap: wrap; gap: 6px; }
.toggle { margin-top: 6px; background: var(--primary); color: var(--primary-foreground); border-radius: 999px; padding: 8px 16px; font-size: 13.5px; font-weight: 600; }
.toggle .c, details[open] > summary .toggle .o { display: none; } details[open] > summary .toggle .c { display: inline; }
.feature .open { border-top: 1px solid var(--border); padding: 22px 0 26px; }
.rail-h { display: flex; align-items: baseline; gap: 12px; padding: 0 28px; margin-bottom: 12px; } .rail-h .h { font-size: 15px; font-weight: 650; } .hint { font-size: 12.5px; color: var(--muted-foreground); }
.track { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(330px, 31%); gap: 14px; overflow-x: auto; scroll-snap-type: x mandatory; align-items: start; padding: 0 28px 18px; scroll-padding: 0 28px; }
.sl { scroll-snap-align: start; border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; display: flex; flex-direction: column; gap: 10px; background: var(--card); }
.slh { display: flex; gap: 8px; align-items: center; font-size: 12px; } .slh .no { background: var(--signal); color: var(--signal-ink); border-radius: 6px; padding: 1px 6px; font-size: 11px; } .slh .sec { font-weight: 600; color: var(--muted-foreground); }
.sl h3 { font-size: 18px; font-weight: 700; letter-spacing: -.015em; line-height: 1.2; }
.lede { font-size: 13.5px; color: var(--body); }
.slv { background: var(--muted); border-radius: 8px; padding: 12px; } .slv .vz-node span { display: none; } .slv .vz-flow { gap: 0; }
.idea, .take { font-size: 13px; line-height: 1.45; } .idea b, .take b { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--muted-foreground); margin-bottom: 2px; }
.idea { background: var(--brand-soft); border-radius: 8px; padding: 8px 10px; } .idea b { color: var(--accent); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; padding: 0 28px; }
.fc { position: relative; display: grid; cursor: pointer; }
.fc input { position: absolute; opacity: 0; }
.face { grid-area: 1 / 1; min-height: 150px; border-radius: var(--radius); padding: 14px; display: flex; flex-direction: column; gap: 6px; transition: opacity .15s ease-out; }
.front { background: var(--card); border: 1px solid var(--input); } .front b { font-size: 17px; font-weight: 700; letter-spacing: -.01em; line-height: 1.2; flex: 1; } .front .q, .front .from { font-size: 11.5px; color: var(--muted-foreground); }
.back { background: var(--primary); color: var(--primary-foreground); opacity: 0; font-size: 12.5px; line-height: 1.4; } .back b { font-size: 13px; } .back .ip { color: #c9c7bf; font-size: 11.5px; } .back .ip i { font-style: normal; font-weight: 600; color: #fff; }
.fc input:checked ~ .back { opacity: 1; } .fc input:checked ~ .front { opacity: 0; } .fc input:focus-visible ~ .face { outline: 2px solid var(--ring, #b45309); outline-offset: 2px; }
.grid-h { font-size: 18px; font-weight: 700; letter-spacing: -.01em; margin-bottom: 14px; } .grid-h .num { color: var(--muted-foreground); font-weight: 500; font-size: 14px; }
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: start; }
.card { border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); overflow: hidden; }
.card[open] { grid-column: 1 / -1; }
.cv { background: var(--muted); padding: 18px; min-height: 196px; display: flex; flex-direction: column; justify-content: center; }
.cv .vz-node span, .cv .vz-row span:not(.tag) { display: none; } .cv .vz-row { grid-template-columns: 1fr; } .cv .vz-side > span:last-child:not(.big) { display: none; } .cv .vz-node { padding: 8px; } .cv .vz-node b { font-size: 12px; overflow-wrap: anywhere; }
.cv .vz-bar { grid-template-columns: minmax(0, 120px) 1fr auto; } .cv .vz-bar .n { display: none; }
.ct { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 7px; }
.ct .sec { font-size: 11.5px; font-weight: 600; color: var(--accent); }
.ct h3 { font-size: 16px; font-weight: 650; line-height: 1.3; letter-spacing: -.01em; }
.idea2 { font-size: 13.5px; color: var(--body); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.ct .meta { font-size: 12px; color: var(--muted-foreground); gap: 10px; }
.card .open { border-top: 1px solid var(--border); padding: 18px 0; } .card .track { padding: 0 16px 14px; } .card .cards { padding: 0 16px; }
@media (max-width: 900px) {
  .wrap { padding: 4px 16px 0; } .intro { grid-template-columns: 1fr; } .tabs { grid-column: 1; grid-row: auto; justify-self: start; }
  .feature > summary { grid-template-columns: 1fr; } .fv { border-radius: var(--radius) var(--radius) 0 0; padding: 18px; } .ft { padding: 18px; } .ft h2 { font-size: 22px; }
  .fv .vz-flow { flex-direction: column; } .fv .vz-arrow { height: 14px; width: auto; transform: rotate(90deg); }
  .rail-h { padding: 0 18px; flex-direction: column; gap: 2px; } .track { grid-auto-columns: 86%; padding: 0 18px 14px; } .track .vz-compare { grid-template-columns: 1fr; } .cards { padding: 0 18px; grid-template-columns: 1fr 1fr; }
  .grid { grid-template-columns: 1fr; }
}
`;
