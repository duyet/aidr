// Lays out one App Store creative asset: art({safe, copy, head, sub, mark, phones}).
// Apple keeps only the art safe area on every device (creative assets
// specifications), so the copy and the top of the lead phone sit inside it and
// the rest may be cropped or covered. ?safe=1 draws that area.
// Phones are plain outlines around unchanged captures: no Apple device art (2.3.10).
const WORDMARK =
  "M69.6 91L55.3 91L49.2 73.4L23.0 73.4L16.9 91L2.5 91L27.6 22.2L44.6 22.2L69.6 91ZM37.1 36.2L36.1 32.8L35.8 33.9Q35.3 35.6 34.6 37.9Q33.9 40.1 26.2 62.6L26.2 62.6L46.0 62.6L39.2 42.8L37.1 36.2ZM88.9 91L74.5 91L74.5 22.2L88.9 22.2L88.9 91ZM114.9 54.3L100.8 54.3L100.8 40.5L114.9 40.5L114.9 54.3ZM114.9 77.3L114.9 87.8Q114.9 93.6 113.7 98.1Q112.4 102.6 109.6 106.5L109.6 106.5L100.6 106.5Q103.8 102.5 105.5 98.5Q107.1 94.5 107.1 91L107.1 91L100.8 91L100.8 77.3L114.9 77.3ZM188.0 56.1L188.0 56.1Q188.0 66.7 183.8 74.7Q179.6 82.6 172.0 86.8Q164.4 91 154.5 91L154.5 91L126.7 91L126.7 22.2L151.6 22.2Q169.0 22.2 178.5 31.0Q188.0 39.7 188.0 56.1ZM173.5 56.1L173.5 56.1Q173.5 45.0 167.7 39.2Q162.0 33.3 151.3 33.3L151.3 33.3L141.1 33.3L141.1 79.9L153.3 79.9Q162.6 79.9 168.0 73.5Q173.5 67.1 173.5 56.1ZM257.9 91L241.7 91L225.7 64.9L208.9 64.9L208.9 91L194.4 91L194.4 22.2L228.8 22.2Q241.1 22.2 247.8 27.5Q254.5 32.8 254.5 42.7L254.5 42.7Q254.5 49.9 250.4 55.2Q246.3 60.4 239.3 62.1L239.3 62.1L257.9 91ZM240.0 43.3L240.0 43.3Q240.0 33.4 227.3 33.4L227.3 33.4L208.9 33.4L208.9 53.7L227.7 53.7Q233.8 53.7 236.9 51.0Q240.0 48.2 240.0 43.3Z";
const COPY = {
  en: {
    head: ["Today's AI news,", "ranked."],
    sub: ["One edition a day,", "in English and Vietnamese."],
  },
  vi: {
    head: ["Tin AI hôm nay,", "xếp hạng sẵn."],
    sub: ["Mỗi ngày một bản tin,", "bằng tiếng Việt và tiếng Anh."],
  },
};
window.art = function art({ safe, copy, head, sub, mark, phones }) {
  const q = new URLSearchParams(location.search);
  const lang = q.get("lang") === "vi" ? "vi" : "en";
  document.documentElement.lang = lang;
  const langs = { same: lang, other: lang === "vi" ? "en" : "vi" };
  const loads = phones.map((p) => {
    const el = document.body.appendChild(document.createElement("div"));
    el.className = p.aux ? "phone aux" : "phone";
    Object.assign(el.style, {
      left: `${p.x}px`,
      top: `${p.y}px`,
      width: `${p.w}px`,
      borderWidth: `${p.w * 0.022}px`,
      borderRadius: `${p.w * 0.155}px`,
    });
    const img = el.appendChild(document.createElement("img"));
    img.style.borderRadius = `${p.w * 0.135}px`;
    // The load event, not img.decode(): headless Chrome's virtual time waits for
    // page load but not for an off-thread decode.
    const loaded = new Promise((resolve) =>
      img.addEventListener("load", resolve, { once: true })
    );
    img.src = `${q.get("dir")}/${p.shot}-${langs[p.lang]}.webp`;
    return loaded;
  });
  const box = document.body.appendChild(document.createElement("div"));
  box.className = "copy";
  box.style.left = `${copy.x}px`;
  const t = COPY[lang];
  box.innerHTML =
    '<svg class="mark" viewBox="2.5 22.2 255.4 84.3" height="' +
    mark +
    '"><path d="' +
    WORDMARK +
    '"/></svg>' +
    t.head.map((line) => `<h1>${line}</h1>`).join("") +
    t.sub.map((line) => `<div class="sub">${line}</div>`).join("");
  const h = [...box.querySelectorAll("h1")],
    s = [...box.querySelectorAll(".sub")];
  h[0].style.marginTop = `${mark * 0.62}px`;
  // The widest line sets the type size: it steps down until every line fits.
  function fit(nodes, size) {
    do {
      for (const n of nodes) n.style.fontSize = `${size}px`;
      size -= 2;
    } while (nodes.some((n) => n.getBoundingClientRect().width > copy.w));
  }
  document.fonts.ready
    .then(() =>
      Promise.all([
        document.fonts.load("700 100px Viet"),
        document.fonts.load("500 100px Viet"),
        ...loads,
      ])
    )
    .then(() => {
      fit(h, head);
      fit(s, sub);
      s[0].style.marginTop = `${parseFloat(h[0].style.fontSize) * 0.34}px`;
      box.style.top = `${safe.y + (safe.h - box.getBoundingClientRect().height) / 2}px`;
      if (q.get("safe")) {
        const frame = document.body.appendChild(document.createElement("div"));
        frame.id = "safe";
        Object.assign(frame.style, {
          left: `${safe.x}px`,
          top: `${safe.y}px`,
          width: `${safe.w}px`,
          height: `${safe.h}px`,
        });
      }
    });
};
