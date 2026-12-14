(() => {
const q = new URLSearchParams(location.search);
const S = { variant: (q.get("variant") || "a").toLowerCase(), lang: q.get("lang") || "en", slide: +(q.get("slide") || 0), view: q.get("view") || "deck", term: q.get("term"), cards: q.get("cards"), card: +(q.get("card") || 2), only: q.get("only") };
const P = window.PAPER, D = P.decks[S.lang], U = D.ui, N = D.slides.length;
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const rich = (t) => esc(t).replace(/\{([a-z-]+)\|([^}]+)\}/g, (_, id, shown) => '<button class="term' + (S.term === id ? " open" : "") + '" data-term="' + id + '">' + shown + "</button>");
const plain = (t) => esc(t).replace(/\{[a-z-]+\|([^}]+)\}/g, "$1");
const tone = (t) => (t && t !== "plain" ? " t-" + t : "");

function visual(v) {
  let h = "";
  if (v.kind === "compare") {
    const side = (s) => '<div class="box' + tone(s.tone) + '"><b>' + esc(s.label) + "</b><span>" + esc(s.text) + "</span>" + (s.big ? "<strong>" + esc(s.big) + "</strong>" : "") + "</div>";
    h = '<div class="v-compare">' + side(v.left) + side(v.right) + "</div>";
  } else if (v.kind === "flow") {
    if (v.stages.every((s) => s.length === 1)) {
      h = '<div class="v-steps">' + v.stages.map((s, i) => { const n = s[0]; return '<div class="box' + tone(n.tone) + (n.detail ? "" : " nodetail") + '"><i class="n">' + (i + 1) + "</i><b>" + esc(n.label) + "</b>" + (n.detail ? "<span>" + esc(n.detail) + "</span>" : "") + "</div>"; }).join("") + "</div>";
    } else {
      h = '<div class="v-fan">' + v.stages.map((s, i) => (i ? '<div class="arr">↓</div>' : "") + '<div class="st' + (s.length === 1 ? " one" : "") + '">' + s.map((n) => '<div class="box' + tone(n.tone) + '">' + esc(n.label) + (n.detail ? "<small>" + esc(n.detail) + "</small>" : "") + "</div>").join("") + "</div>").join("") + "</div>";
    }
  } else if (v.kind === "rows") {
    h = '<div class="v-rows">' + v.rows.map((r) => '<div class="box' + tone(r.tone) + '"><b class="tag">' + esc(r.tag) + "</b><span>" + esc(r.text) + "</span></div>").join("") + (v.footer ? '<div class="box foot' + tone(v.footer.tone) + '">' + esc(v.footer.text) + "</div>" : "") + "</div>";
  } else if (v.kind === "bars") {
    const top = Math.max(...v.bars.map((b) => b.value));
    h = '<div class="v-bars">' + v.bars.map((b) => '<div class="bar' + (b.highlight ? " top" : "") + '"><b>' + esc(b.label) + '</b><div class="track"><div class="fill" style="width:' + (100 * b.value) / v.max + '%"></div></div><div class="val">' + b.value + esc(v.unit) + (b.sub ? "<small>" + esc(b.sub) + "</small>" : "") + "</div></div>").join("") + "</div>";
  } else if (v.kind === "grid") {
    h = '<div class="v-grid" style="grid-template-columns:repeat(' + v.cols + ',1fr)">' + [...v.cells].map((c) => '<i class="' + c + '"></i>').join("") + '</div><div class="legend">' + v.legend.map((l) => '<div><i class="' + l.state + '"></i>' + esc(l.label) + "</div>").join("") + "</div>";
  }
  return '<div class="v">' + h + (v.caption ? '<div class="cap">' + esc(v.caption) + "</div>" : "") + "</div>";
}
const kicker = (s, i) => '<div class="kicker"><span class="n">' + (i + 1) + " / " + N + "</span>" + esc(s.kicker) + "</div>";
const take = (s) => '<div class="take"><span class="lab i">' + U.idea + "</span><p>" + rich(s.idea) + '</p><span class="lab u">' + U.use + "</span><p>" + rich(s.use) + "</p></div>";
const panel = (s) => '<div class="panel">' + visual(s.visual) + "</div>";
const dots = (n, on) => '<div class="dots">' + Array.from({ length: n }, (_, i) => '<i class="' + (i === on ? "on" : "") + '"></i>').join("") + "</div>";
const video = (quote) => '<div class="video"><div class="poster" style="background-image:url(' + P.video.poster + ')"><span class="play"></span><span class="dur">' + P.video.duration + '</span></div><div class="who"><b>' + P.video.name + " · " + P.video.role[S.lang] + "</b><span>" + P.video.handle + " · " + P.video.stats[S.lang] + "</span>" + (quote && P.video.quote[S.lang] ? "<q>" + esc(P.video.quote[S.lang]) + "</q>" : "") + "</div></div>";

const site = '<div class="site"><div class="logo"><i>;</i>AI;DR</div><nav><span>' + (S.lang === "vi" ? "Hôm nay" : "Today") + '</span><span class="on">Papers</span><span>Models</span><span>' + (S.lang === "vi" ? "Tuần" : "Weeks") + '</span></nav><span class="sp"></span><span class="lang">' + (S.lang === "vi" ? "Tiếng Việt" : "English") + "</span></div>";
const rail = () => '<aside class="rail"><div><h3>' + U.authors + "</h3>" + video(true) + '</div><button class="cta" data-go="cards">' + U.cards + " <small>" + D.glossary.length + " " + U.terms + ' →</small></button><div><h3>' + U.models + "</h3>" + P.models.map((m) => '<div class="mrow"><b>' + m.name + "</b><span>" + m.meta + "</span></div>").join("") + "</div><div><h3>" + U.tech + '</h3><div class="chips">' + P.techniques.map((t) => '<span class="chip">' + t + "</span>").join("") + '</div></div><div class="srcs">' + U.built + ": " + P.sources.map((s) => s.name[S.lang]).join(", ") + ".</div></aside>";
const head = () => '<div class="crumb">Papers <span>/</span> <span class="pill">' + U.trending + " #" + P.trend.rank + '</span><span>' + P.trend.reasons[S.lang].join(" · ") + '</span></div><h1 class="ptitle">' + esc(P.title) + '</h1><div class="pmeta"><span>' + P.authors.slice(0, 3).join(", ") + (S.lang === "vi" ? " và " + (P.authorCount - 3) + " người khác" : " and " + (P.authorCount - 3) + " others") + "</span><span>" + P.orgs.join(", ") + "</span><span>" + (S.lang === "vi" ? "9/12/2026" : "Dec 9, 2026") + '</span><a href="#">' + U.read + " ↗</a></div>";

function desktop() {
  const s = D.slides[Math.min(S.slide, N - 1)], i = Math.min(S.slide, N - 1);
  let main = "";
  if (S.variant === "a") {
    main = head() + '<div class="A-desk"><div class="txt">' + kicker(s, i) + '<h2 class="stitle">' + esc(s.title) + '</h2><p class="lede">' + rich(s.lede) + "</p>" + take(s) + "</div>" + panel(s) + '</div><div class="ctl"><button class="navbtn" data-step="-1">‹</button>' + dots(N, i) + '<button class="navbtn" data-step="1">›</button><span class="sp"></span><span class="hint">' + (S.lang === "vi" ? "Phím ← → để chuyển · bấm từ gạch chân để xem giải thích" : "← → to move · click an underlined term to expand it") + "</span></div>";
  } else if (S.variant === "b") {
    main = head() + '<div class="B-desk">' + D.slides.map((x, k) => '<div class="row" id="b-row-' + k + '"><span class="rn">' + (k + 1) + '</span><div class="txt"><div class="kicker">' + esc(x.kicker) + '</div><h2 class="stitle">' + esc(x.title) + '</h2><p class="lede">' + rich(x.lede) + "</p>" + take(x) + "</div>" + panel(x) + "</div>").join("") + "</div>";
  } else {
    const prev = D.slides[i - 1], next = D.slides[i + 1];
    const ghost = (g) => (g ? '<div class="ghost"><span>' + esc(g.kicker) + "</span><b>" + esc(g.title) + "</b></div>" : '<div class="ghost" style="visibility:hidden"></div>');
    main = head() + '<div class="C-desk-wrap dark"><button class="navbtn" data-step="-1">‹</button>' + ghost(prev) + story(s, i, "") + ghost(next) + '<button class="navbtn" data-step="1">›</button></div>';
  }
  return site + '<div class="wrap"><main>' + main + "</main>" + rail() + "</div>";
}
function story(s, i, cls) {
  return '<div class="C ' + cls + '"><div class="segs">' + D.slides.map((_, k) => '<i class="' + (k < i ? "done" : k === i ? "on" : "") + '"></i>').join("") + '</div><div class="top">' + kicker(s, i) + "<span>✕</span></div>" + panel(s) + '<h2 class="stitle">' + esc(s.title) + '</h2><p class="lede">' + rich(s.lede) + '</p><div class="ideaC"><small>' + U.idea + "</small>" + plain(s.idea) + '</div><p class="useC"><b>' + U.use + ":</b> " + rich(s.use) + "</p></div>";
}
const status = '<div class="status"><span>9:41</span><i class="isl"></i><span class="num" style="font-size:12px">5G ▮▮▮</span></div>';
const tabbar = '<div class="tabbar">' + (S.lang === "vi" ? ["Hôm nay", "Feed", "Lưu trữ", "Tìm kiếm"] : ["Today", "Feed", "Archive", "Search"]).map((t, k) => '<div class="' + (k === 0 ? "on" : "") + '"><i></i>' + t + "</div>").join("") + "</div>";
const pnav = '<div class="nav"><span class="back">‹ Papers</span><b class="ntitle">' + P.short + '</b><span class="acts"><span class="ic">' + (S.lang === "vi" ? "VI" : "EN") + '</span><span class="ic">↑</span></span></div>';
const phead = '<div class="phead"><div class="l1"><span class="pill">' + U.trending + " #" + P.trend.rank + "</span><span>Meta FAIR · " + (S.lang === "vi" ? "9/12" : "Dec 9") + '</span></div><h1>' + P.short + "</h1></div>";
function phone() {
  if (S.variant === "a") {
    const cards = D.slides.map((s, i) => '<div class="card">' + kicker(s, i) + '<h2 class="stitle">' + esc(s.title) + '</h2><p class="lede">' + rich(s.lede) + "</p>" + panel(s) + take(s) + "</div>").join("") + '<div class="card authorcard"><div class="kicker">' + U.authors + "</div>" + video(true) + '<div class="chips">' + P.models.slice(0, 2).map((m) => '<span class="chip">' + m.name + "</span>").join("") + '<span class="chip">+2</span></div><div class="srcs">' + U.built + ": " + P.sources.map((s) => s.name[S.lang]).join(", ") + ".</div></div>";
    return status + pnav + '<div class="A-phone" id="a-phone">' + cards + '</div><div class="pfoot">' + dots(N + 1, S.slide) + '<div class="acts"><button>▶ ' + (S.lang === "vi" ? "Video tác giả" : "Author video") + " · " + P.video.duration + '</button><button class="main">' + U.cards + " · " + D.glossary.length + "</button></div></div>" + tabbar;
  }
  if (S.variant === "b") {
    const secs = D.slides.map((s, i) => '<div class="sec" id="b-sec-' + i + '">' + kicker(s, i) + '<h2 class="stitle">' + esc(s.title) + '</h2><p class="lede">' + rich(s.lede) + "</p>" + panel(s) + take(s) + "</div>").join("");
    return status + pnav + '<div class="B-phone" id="b-phone">' + phead.replace('class="phead"', 'class="phead" style="padding-left:0;padding-right:0"') + secs + '</div><div class="toc">' + D.slides.map((_, k) => '<i class="' + (k === S.slide ? "on" : "") + '"></i>').join("") + "</div>" + tabbar;
  }
  const i = Math.min(S.slide, N - 1);
  return '<div class="status" style="position:absolute;left:0;right:0;z-index:3;color:#f5f4ee"><span>9:41</span><i class="isl"></i><span class="num" style="font-size:12px">5G ▮▮▮</span></div>' + story(D.slides[i], i, "C-phone");
}

function termBody(g) {
  const k = D.glossary.findIndex((x) => x.id === g.id);
  return '<h4>' + esc(g.term) + "<small>" + (k + 1) + " " + U.of + " " + D.glossary.length + "</small></h4><p>" + esc(g.short) + "</p>" + visual(g.visual) + '<div class="inp"><small>' + U.inPaper + "</small>" + esc(g.inPaper) + '</div><div class="popfoot"><span>✓ ' + U.addCard + "</span><b>" + U.allTerms + " →</b></div>";
}
function showTerm() {
  const g = D.glossary.find((x) => x.id === S.term);
  if (!g) return;
  const page = document.getElementById("page"), el = page.querySelector('.term[data-term="' + g.id + '"]');
  if (el && S.only !== "phone") {
    const r = el.getBoundingClientRect(), pr = page.getBoundingClientRect();
    const pop = document.createElement("div"); pop.className = "pop"; pop.innerHTML = termBody(g);
    page.appendChild(pop);
    let left = Math.min(Math.max(r.left - pr.left - 20, 12), pr.width - 342), top = r.bottom - pr.top + 8;
    if (top + pop.offsetHeight > pr.height - 8) top = Math.max(8, r.top - pr.top - pop.offsetHeight - 8);
    pop.style.left = left + "px"; pop.style.top = top + "px";
  }
  const screen = document.getElementById("screen");
  const dark = S.variant === "c" ? " dark" : "";
  screen.insertAdjacentHTML("beforeend", '<div class="scrim"></div><div class="sheet' + dark + '"><div class="grab"></div>' + termBody(g) + "</div>");
}
function cardHtml(side, modal) {
  const g = D.glossary[S.card], n = D.glossary.length;
  const front = '<div class="cardf front"><small>' + U.what + "</small><h2>" + esc(g.term) + '</h2><p class="ctx">' + (S.lang === "vi" ? "Xuất hiện ở slide 4: " : "Seen on slide 4: ") + "“" + plain(D.slides[3].title) + "”" + '</p><span class="flip">' + U.flip + "</span></div>";
  const back = '<div class="cardf back"><h2>' + esc(g.term) + "</h2><p>" + esc(g.short) + "</p>" + visual(g.visual) + '<div class="inp"><small>' + U.inPaper + "</small>" + esc(g.inPaper) + "</div></div>";
  return '<div class="fc' + (modal ? " modal" : "") + '">' + (modal ? "" : '<div style="height:50px;flex:none"></div>') + '<div class="bar"><span>✕</span><div class="prog"><i style="width:' + (100 * (S.card + 1)) / n + '%"></i></div><span class="num">' + (S.card + 1) + " / " + n + '</span></div><div class="deckarea"><div class="cardf b2"></div><div class="cardf b1"></div>' + (side === "back" ? back : front) + '</div><div class="btns"><button>' + U.again + '</button><button class="g">' + U.got + "</button></div></div>";
}
function showCards() {
  const page = document.getElementById("page"), screen = document.getElementById("screen");
  page.insertAdjacentHTML("beforeend", '<div class="scrim"></div>' + cardHtml(S.cards, true));
  screen.insertAdjacentHTML("beforeend", cardHtml(S.cards, false));
}

function indexView() {
  const vi = S.lang === "vi", I = window.INDEX;
  const row = (p, k) => '<div class="prow' + (k === 0 ? " first" : "") + '"><span class="rk">' + p.rank + "</span><div><h3>" + esc(p.title) + '</h3><p class="why">' + esc(p.why[S.lang]) + '</p><div class="meta">' + (p.org ? "<span>" + p.org + " ·</span>" : "") + "<span>" + p.date + "</span>" + (p.deck ? '<span class="badge s">' + (vi ? "7 slide" : "7 slides") + "</span>" : '<span class="badge">' + (vi ? "Chưa có slide" : "No deck yet") + "</span>") + (p.video ? '<span class="badge">▶ ' + (vi ? "Video tác giả" : "Author video") + "</span>" : "") + (p.models ? '<span class="badge">' + p.models + " model</span>" : "") + (p.stories ? '<span class="badge">' + p.stories + (vi ? " tin" : p.stories > 1 ? " stories" : " story") + "</span>" : "") + p.tech.slice(0, 1).map((t) => '<span class="chip">' + t + "</span>").join("") + "</div></div></div>";
  const filters = [vi ? "Có slide" : "Has deck", vi ? "Video tác giả" : "Author video", vi ? "Có model" : "Linked to a model", "Self-supervised learning", "Diffusion Transformer", "Agents"];
  const search = '<div class="search">⌕ <span>' + (vi ? "Tìm paper, tác giả, kỹ thuật…" : "Search papers, authors, techniques…") + "</span><kbd>/</kbd></div>";
  const tabs = [vi ? "Đang nổi" : "Trending", vi ? "Mới" : "New", vi ? "Paper của ngày" : "Paper of the day"];
  const s0 = D.slides[0];
  document.getElementById("page").innerHTML = site + '<div class="ix"><main><h1>Papers</h1><p class="sub">' + (vi ? "Paper AI đang được bàn nhiều nhất, mỗi paper giải thích bằng 7 slide." : "The AI papers people are talking about, each explained in 7 slides.") + "</p>" + search + '<div class="tabs">' + tabs.map((t, k) => '<span class="' + (k === 0 ? "on" : "") + '">' + t + "</span>").join("") + '</div><div class="chips" style="margin-bottom:6px">' + filters.map((f, k) => '<span class="chip' + (k === 0 ? " on" : "") + '">' + f + "</span>").join("") + "</div>" + I.slice(0, 6).map(row).join("") + '</main><aside class="rail" style="padding-top:6px"><div class="pick"><span class="pill" style="align-self:flex-start">' + (vi ? "Paper của ngày · 14/12" : "Paper of the day · Dec 14") + "</span><h4>" + P.short + "</h4>" + visual(s0.visual) + '<p style="font-size:12.5px;color:var(--body)">' + plain(s0.idea) + '</p></div><div><h3>' + (vi ? "Kỹ thuật nổi trong tuần" : "Techniques this week") + '</h3><div class="chips">' + ["Diffusion Transformer · 6", "Self-supervised learning · 4", "Flow matching · 3", "Sparse attention · 2", "LoRA · 2"].map((t) => '<span class="chip">' + t + "</span>").join("") + '</div></div><div><h3>' + (vi ? "Model mới có paper" : "New models with a paper") + "</h3>" + [["universal-brain-base", "Dec 9"], ["Ideogram 4.6 dev", "Dec 9"], ["Theta", "Dec 8"]].map((m) => '<div class="mrow"><b>' + m[0] + "</b><span>" + m[1] + "</span></div>").join("") + "</div></aside></div>";
  document.getElementById("screen").innerHTML = status + '<div class="ixp"><h1><span class="lg">;</span>Papers <small>⌄</small></h1><div class="seg">' + tabs.map((t, k) => '<span class="' + (k === 0 ? "on" : "") + '">' + t + '</span>').join("") + '</div><div class="hscroll">' + filters.slice(0, 4).map((f, k) => '<span class="chip' + (k === 0 ? " on" : "") + '">' + f + "</span>").join("") + "</div>" + I.map(row).join("") + "</div>" + tabbar;
}

function toolbar() {
  const link = (k, v, label) => { const p = new URLSearchParams(location.search); p.set(k, v); if (k !== "term") p.delete("term"); if (k !== "cards") p.delete("cards"); return '<a class="' + (String(S[k] || "") === String(v) ? "on" : "") + '" href="?' + p + '">' + label + "</a>"; };
  document.getElementById("toolbar").innerHTML = "<b>AI;DR paper deck · throwaway prototype</b>" +
    '<div class="grp"><span>Variant</span>' + link("variant", "a", "A · Carousel card") + link("variant", "b", "B · Scroll page") + link("variant", "c", "C · Stories") + "</div>" +
    '<div class="grp"><span>Lang</span>' + link("lang", "en", "EN") + link("lang", "vi", "VI") + "</div>" +
    '<div class="grp"><span>Slide</span>' + D.slides.map((_, i) => link("slide", i, i + 1)).join("") + link("slide", 7, "▶") + "</div>" +
    '<div class="grp"><span>State</span>' + link("term", "masked-autoencoder", "Term") + link("cards", "front", "Card front") + link("cards", "back", "Card back") + link("view", S.view === "index" ? "deck" : "index", S.view === "index" ? "Deck" : "Index") + "</div>";
}

document.body.dataset.variant = S.variant;
if (S.only) document.body.classList.add("only", "only-" + S.only);
document.documentElement.lang = S.lang;
document.getElementById("url").textContent = "aidr.today/papers" + (S.view === "index" ? "" : "/" + P.id) + (S.lang === "vi" ? "?lang=vi" : "");
toolbar();
if (S.view === "sheet") {
  document.body.classList.add("only");
  document.getElementById("stage").outerHTML = '<div class="sheetgrid">' + D.slides.map((s, i) => '<div class="card">' + kicker(s, i) + '<h2 class="stitle">' + esc(s.title) + '</h2><p class="lede">' + rich(s.lede) + "</p>" + panel(s) + take(s) + "</div>").join("") + '<div class="card authorcard"><div class="kicker">' + U.authors + "</div>" + video(true) + '<div class="chips">' + P.models.map((m) => '<span class="chip">' + m.name + "</span>").join("") + '</div><div class="srcs">' + U.built + ": " + P.sources.map((s) => s.name[S.lang]).join(", ") + ".</div></div></div>";
} else if (S.view === "index") indexView();
else {
  document.getElementById("page").innerHTML = desktop();
  const screen = document.getElementById("screen");
  screen.className = "screen" + (S.variant === "c" ? " dark" : "");
  screen.innerHTML = phone();
  const ap = document.getElementById("a-phone"); if (ap) ap.scrollLeft = Math.max(0, S.slide * 355 - 8);
  const bp = document.getElementById("b-phone"), bs = document.getElementById("b-sec-" + S.slide); if (bp && bs && S.slide) bp.scrollTop = bs.offsetTop - bp.offsetTop - 4;
  const br = document.getElementById("b-row-" + S.slide); if (br && S.slide) document.getElementById("page").scrollTop = br.offsetTop - 70;
  if (S.term) showTerm();
  if (S.cards) showCards();
}
document.addEventListener("click", (e) => {
  const p = new URLSearchParams(location.search);
  const t = e.target.closest(".term"), st = e.target.closest("[data-step]"), go = e.target.closest("[data-go]");
  if (t) { p.set("term", t.dataset.term); p.delete("cards"); location.search = p; }
  else if (st) { p.set("slide", Math.max(0, Math.min(N - 1, S.slide + +st.dataset.step))); p.delete("term"); location.search = p; }
  else if (go) { p.set("cards", "front"); p.delete("term"); location.search = p; }
  else if (e.target.closest(".scrim")) { p.delete("term"); p.delete("cards"); location.search = p; }
  else if (e.target.closest(".fc .cardf")) { p.set("cards", S.cards === "front" ? "back" : "front"); location.search = p; }
});
document.addEventListener("keydown", (e) => { const p = new URLSearchParams(location.search); if (e.key === "ArrowRight" || e.key === "ArrowLeft") { p.set("slide", Math.max(0, Math.min(N, S.slide + (e.key === "ArrowRight" ? 1 : -1)))); p.delete("term"); location.search = p; } });
})();