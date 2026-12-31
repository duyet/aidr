(() => {
  // One paused GSAP timeline for the whole film. Times come from build.mjs (CFG.ev), so every
  // effect in the mix sits on the hit it belongs to. Arrivals use the parking ease: each frame
  // covers 15% of the distance left, so things arrive fast and land soft.
  const { TOTAL, n, ev, cams, tilt, tall } = CFG;
  const tl = gsap.timeline({ paused: true });
  const park =
    (dur, k = 0.15) =>
    (p) =>
      (1 - (1 - k) ** (p * dur * 30)) / (1 - (1 - k) ** (dur * 30));
  const $ = (id) => document.getElementById(id);
  const arrive = (el, from, to, at, dur) =>
    tl.fromTo(el, from, { ...to, duration: dur, ease: park(dur) }, at);
  const later = (el, from, to, at, dur) =>
    tl.fromTo(
      el,
      from,
      { ...to, duration: dur, ease: park(dur), immediateRender: false },
      at
    );
  // The camera centres the point [x, y] of the shot at a zoom, kept inside the screen; null is the
  // whole screen. A lift moves the shot up past its end, the way a pull past the last row does.
  const camAt = (f, el) => {
    if (!f) return { x: 0, y: 0, scale: 1 };
    const [fx, fy, s, lift = 0] = f;
    const pw = el.offsetWidth;
    const ph = el.offsetHeight;
    const x = Math.min(0, Math.max(pw * (1 - s), pw * (0.5 - fx * s)));
    const y = Math.min(0, Math.max(ph * (1 - s), ph * (0.5 - fy * s)));
    return { x, y: y + lift * ph, scale: s };
  };

  for (let k = 0; k < n; k += 1) {
    const e = ev[k];
    const cam = $("cam" + k);
    const phone = $("phone" + k);
    const rot = k % 2 ? tilt : -tilt;
    const [from, to] = cams[k];
    // A slow push on the scene root from its first frame keeps every hold alive.
    tl.fromTo(
      $("push" + k),
      { scale: 1 },
      { scale: 1.03, duration: e.dur, ease: "none" },
      e.start
    );
    // The phone is on screen from the cut's first frame and settles from just below.
    if (k === 0) tl.set(phone, { rotation: rot }, 0);
    else
      arrive(
        phone,
        { y: 70, rotation: rot + 1.5 },
        { y: 0, rotation: rot },
        e.start,
        0.5
      );

    // Camera: the hook opens close on the pencil stroke while it draws, then pulls out to the whole
    // card; the summary pushes in on the sentence; the story is pulled up past its end to the next
    // story, whose headline lines then get their markers; Settings pulls out.
    tl.set(cam, camAt(from, cam), e.start);
    arrive(cam, camAt(from, cam), camAt(to, cam), e.cam, 0.75);
    // The pencil stroke already in the shot is drawn left to right: a patch of the card's white
    // over it shrinks toward its right end.
    const patch = $("patch" + k);
    if (patch)
      tl.fromTo(
        patch,
        { scaleX: 1 },
        { scaleX: 0, duration: 0.6, ease: "power1.inOut" },
        e.stroke
      );
    cam.querySelectorAll(".ul").forEach((ul, i) => {
      arrive(ul, { scaleX: 0 }, { scaleX: 1 }, e.uls[i], 0.45);
    });

    // A second Settings page arrives as its own card over the first, which steps back.
    const b = $("phone" + k + "b");
    if (b) {
      tl.set(b, { autoAlpha: 0 }, e.start);
      tl.set(b, { autoAlpha: 1 }, e.swap);
      later(
        phone,
        { x: 0, scale: 1 },
        { x: tall ? -40 : -70, scale: 0.94 },
        e.swap,
        0.55
      );
      later($("dim" + k), { opacity: 0 }, { opacity: 0.3 }, e.swap, 0.55);
      arrive(
        b,
        { x: tall ? 760 : 640, y: 20, rotation: -rot + 6 },
        { x: tall ? 30 : 50, y: 20, rotation: -rot },
        e.swap,
        0.55
      );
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
