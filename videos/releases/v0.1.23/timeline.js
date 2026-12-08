(() => {
  // One paused GSAP timeline for the whole film. Times come from build.mjs (CFG.ev), so every
  // effect in the mix sits on the hit it belongs to. Arrivals use the parking ease: each frame
  // covers 15% of the distance left, so things arrive fast and land soft.
  const { TOTAL, n, ev, focus, swapDir, tilt } = CFG;
  const tl = gsap.timeline({ paused: true });
  const park = (dur, k = 0.15) => (p) => (1 - Math.pow(1 - k, p * dur * 30)) / (1 - Math.pow(1 - k, dur * 30));
  const $ = (id) => document.getElementById(id);
  const arrive = (el, from, to, at, dur) => tl.fromTo(el, from, { ...to, duration: dur, ease: park(dur) }, at);
  const later = (el, from, to, at, dur, ease) => tl.fromTo(el, from, { ...to, duration: dur, ease: ease ?? park(dur), immediateRender: false }, at);
  // The camera centres the focus point [x, y] of the shot at a zoom, kept inside the screen.
  const camAt = (f, el) => {
    if (!f) return { x: 0, y: 0, scale: 1 };
    const [fx, fy, s] = f;
    const pw = el.offsetWidth;
    const ph = el.offsetHeight;
    const x = Math.min(0, Math.max(pw * (1 - s), pw * (0.5 - fx * s)));
    const y = Math.min(0, Math.max(ph * (1 - s), ph * (0.5 - fy * s)));
    return { x, y, scale: s };
  };
  const full = null; // the whole screen

  for (let k = 0; k < n; k += 1) {
    const e = ev[k];
    const cam = $("cam" + k);
    const phone = $("phone" + k);
    const rot = k % 2 ? tilt : -tilt;
    // A slow push on the scene root from its first frame keeps every hold alive.
    tl.fromTo($("push" + k), { scale: 1 }, { scale: 1.03, duration: e.dur, ease: "none" }, e.start);
    if (k === 0) tl.set(phone, { rotation: rot }, 0);
    else arrive(phone, { y: 90, rotation: rot + 2, opacity: 0 }, { y: 0, rotation: rot, opacity: 1 }, e.start, 0.5);

    // Camera: the hook opens close on the card and pulls out; the summary pushes in on the
    // sentence; Read next pans on from where the summary left off; Settings pulls out.
    const from = k === 1 ? full : k === 2 ? focus[1] : focus[k];
    const to = k === 0 || k === 3 ? full : focus[k];
    arrive(cam, camAt(from, cam), camAt(to, cam), e.cam, 0.75);

    if (e.swap != null) {
      const pa = $("pa" + k);
      const pb = $("pb" + k);
      if (swapDir[k] === "y") {
        // Pull past the end: the story lifts away and the day's next stories rise under it.
        later(pa, { y: 0 }, { y: -phone.offsetHeight }, e.swap, 0.55, "power2.inOut");
        arrive(pb, { y: phone.offsetHeight }, { y: 0 }, e.swap, 0.55);
      } else {
        // A Settings row opens its own page, pushed in from the right.
        later(pa, { x: 0 }, { x: -0.3 * phone.offsetWidth }, e.swap, 0.55, "power2.out");
        later($("dim" + k), { opacity: 0 }, { opacity: 0.35 }, e.swap, 0.55, "power2.out");
        arrive(pb, { x: phone.offsetWidth }, { x: 0 }, e.swap, 0.55);
      }
    }

    // The line lands on its spoken word; the marker sweeps once it has settled.
    arrive($("kick" + k), { y: 28, opacity: 0 }, { y: 0, opacity: 1 }, Math.max(e.start, e.line - 0.1), 0.5);
    arrive($("line" + k), { y: 44, opacity: 0 }, { y: 0, opacity: 1 }, e.line, 0.55);
    const hl = document.querySelector("#line" + k + " .hl");
    if (hl) arrive(hl, { scaleX: 0 }, { scaleX: 1 }, e.marker, 0.4);
  }

  // Close: the tile lands with the sting, then the name, the address and its marker.
  const c = ev[n];
  tl.fromTo($("push" + n), { scale: 1 }, { scale: 1.03, duration: c.dur, ease: "none" }, c.start);
  arrive($("c-tile"), { scale: 1.35, opacity: 0 }, { scale: 1, opacity: 1 }, c.start, 0.45);
  arrive($("c-kicker"), { y: 30, opacity: 0 }, { y: 0, opacity: 1 }, c.start + 0.3, 0.5);
  arrive($("c-url"), { y: 26, opacity: 0 }, { y: 0, opacity: 1 }, Math.max(c.start + 0.4, c.line), 0.5);
  arrive(document.querySelector("#c-url .hl"), { scaleX: 0 }, { scaleX: 1 }, Math.max(c.start + 0.95, c.marker), 0.4);
  arrive($("c-meta"), { opacity: 0 }, { opacity: 1 }, Math.max(c.start + 1.1, c.marker + 0.1), 0.5);

  // Captions cut in and out with their words (two frames each way), so the picture stays the thing moving.
  document.querySelectorAll(".cap").forEach((cap) => {
    const a = Number(cap.dataset.start);
    const b = a + Number(cap.dataset.duration);
    const line = cap.firstElementChild;
    tl.fromTo(line, { opacity: 0 }, { opacity: 1, duration: 0.05, ease: "none" }, a);
    tl.fromTo(line, { opacity: 1 }, { opacity: 0, duration: 0.05, ease: "none", immediateRender: false }, b - 0.05);
  });

  tl.to({}, { duration: TOTAL }, 0);
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
})();
