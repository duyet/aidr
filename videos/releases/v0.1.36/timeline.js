(() => {
  // One paused GSAP timeline for the whole film. Times come from build.mjs (CFG.ev), so every
  // effect in the mix sits on the hit it belongs to. Arrivals use the parking ease: each frame
  // covers 15% of the distance left, so things arrive fast and land soft.
  const { TOTAL, n, ev, kinds, mid, px, card, openTo, tilt } = CFG;
  const tl = gsap.timeline({ paused: true });
  const park =
    (dur, k = 0.15) =>
    (p) =>
      (1 - (1 - k) ** (p * dur * 30)) / (1 - (1 - k) ** (dur * 30));
  const $ = (id) => document.getElementById(id);
  const arrive = (el, from, to, at, dur) =>
    tl.fromTo(el, from, { ...to, duration: dur, ease: park(dur) }, at);
  // The card is one tall sheet; a clip shows a band of it, from `top` to `bottom` in page px.
  const band = (top, bottom, side = 0) =>
    `inset(${top * px}px ${side * px}px ${(card.open - bottom) * px}px ${side * px}px round 36px)`;
  // Where the sheet sits so that a band is centred on the frame's card line.
  const centred = (top, bottom) => mid - ((top + bottom) / 2) * px;

  const end = card.closed - 12; // the closed story, without the rule under it

  for (let k = 0; k < n; k += 1) {
    const e = ev[k];
    const sheet = $("card" + k);
    const rot = k % 2 ? tilt : -tilt;
    // A slow push on the scene root from its first frame keeps every hold alive.
    tl.fromTo(
      $("push" + k),
      { scale: 1 },
      { scale: 1.03, duration: e.dur, ease: "none" },
      e.start
    );
    const whole = {
      y: centred(0, end),
      clipPath: band(0, end),
      scale: 1,
    };
    if (kinds[k] === "grow") {
      // The hook: only the box of key numbers, then the frame grows to the whole story around it.
      const [a, b] = [card.facts[0] - 5, card.facts[1] + 5];
      const zoom = 1.08;
      const box = {
        y: mid - ((a + b) / 2) * px * zoom,
        clipPath: band(a, b, 11),
        scale: zoom,
      };
      tl.set(sheet, { rotation: rot }, 0);
      arrive(sheet, box, whole, e.move, 0.75);
    } else {
      // The same story opens in place: its panel turns on, the sheet grows down past its old end,
      // and the camera steps back to hold it down to its sources.
      tl.set(sheet, { rotation: rot }, e.start);
      // 9:16 is too narrow to show all of it at a readable size, so there the camera pans down to the
      // numbers and the new text instead.
      const top = openTo.fromFacts ? card.facts[0] - 12 : 0;
      const all = {
        y: openTo.mid - ((top + card.shown) / 2) * px * openTo.scale,
        clipPath: band(top, card.shown),
        scale: openTo.scale,
      };
      arrive(sheet, whole, all, e.move, 0.75);
      // A cut, as on the page: a fade would show both chevrons and slice the first new line.
      tl.set($("was" + k), { opacity: 0 }, e.move);
    }

    // The line is on screen from the cut and settles; the marker sweeps once it has landed.
    arrive($("line" + k), { y: 36 }, { y: 0 }, e.start, 0.55);
    const hl = document.querySelector("#line" + k + " .hl");
    if (hl) arrive(hl, { scaleX: 0 }, { scaleX: 1 }, e.marker, 0.4);
  }

  // Close: the tile lands with the sting, then the name, the address and its marker.
  const c = ev[n];
  tl.fromTo(
    $("push" + n),
    { scale: 1 },
    { scale: 1.03, duration: c.dur, ease: "none" },
    c.start
  );
  arrive($("c-tile"), { scale: 1.35 }, { scale: 1 }, c.start, 0.45);
  arrive(
    $("c-kicker"),
    { y: 30, opacity: 0 },
    { y: 0, opacity: 1 },
    c.start + 0.25,
    0.5
  );
  arrive($("c-url"), { y: 26, opacity: 0 }, { y: 0, opacity: 1 }, c.line, 0.5);
  arrive(
    document.querySelector("#c-url .hl"),
    { scaleX: 0 },
    { scaleX: 1 },
    c.marker,
    0.4
  );
  arrive($("c-meta"), { opacity: 0 }, { opacity: 1 }, c.marker + 0.1, 0.5);

  // Captions cut in and out with their words (two frames each way), so the picture stays the thing moving.
  document.querySelectorAll(".cap").forEach((cap) => {
    const a = Number(cap.dataset.start);
    const b = a + Number(cap.dataset.duration);
    const line = cap.firstElementChild;
    // The caption rides its scene's push, so it stays lined up with the headline.
    const sec = ev[Number(cap.dataset.section)];
    const pushed = (t) => 1 + (0.03 * (t - sec.start)) / sec.dur;
    tl.fromTo(
      cap,
      { scale: pushed(a) },
      { scale: pushed(b), duration: b - a, ease: "none" },
      a
    );
    tl.fromTo(
      line,
      { opacity: 0 },
      { opacity: 1, duration: 0.05, ease: "none" },
      a
    );
    tl.fromTo(
      line,
      { opacity: 1 },
      { opacity: 0, duration: 0.05, ease: "none", immediateRender: false },
      b - 0.05
    );
  });

  tl.to({}, { duration: TOTAL }, 0);
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
})();
