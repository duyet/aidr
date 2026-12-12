// The film's one paused timeline. Inlined by scripts/build.mjs after "const CFG = {...}".
// Seek-safe: fromTo with explicit from-states, no repeats, no randomness, transforms and paint only.
(() => {
  const { W, H, S, L, TOTAL, FPS, PH, cues, blocks, slash } = CFG;
  const tl = gsap.timeline({ paused: true });
  const $ = (id) => document.getElementById(id);

  // Arrive fast, land soft: each frame covers 15% of the remaining distance (aidr-motion-designer).
  const park =
    (dur, k = 0.15) =>
    (p) =>
      (1 - (1 - k) ** (p * dur * FPS)) / (1 - (1 - k) ** (dur * FPS));
  const arrive = (el, from, to, at, dur = 0.6, k = 0.15) =>
    tl.fromTo(
      el,
      from,
      { ...to, duration: dur, ease: park(dur, k), immediateRender: false },
      at
    );
  // One linear move for a whole shot: the camera push.
  const drift = (el, from, to, a, b) =>
    tl.fromTo(
      el,
      from,
      { ...to, duration: b - a, ease: "none", immediateRender: false },
      a
    );
  const push = (el, a, b, amount = 0.03) =>
    drift(el, { scale: 1 }, { scale: 1 + amount }, a, b);
  const hide = (el, at) => tl.set(el, { autoAlpha: 0 }, at);

  // A phone's transform that centres it at (cx, cy) at a given on-screen width.
  const at = (cx, cy, w, extra = {}) => ({
    x: cx - PH.w / 2,
    y: cy - PH.h / 2,
    z: 0,
    scale: w / PH.w,
    rotationX: 0,
    rotationY: 0,
    rotation: 0,
    ...extra,
  });
  // The same, with the point "focus" of the way down the screen sitting at y.
  const focusAt = (cx, y, w, focus, extra) =>
    at(cx, y + (0.5 - focus) * ((PH.h * w) / PH.w), w, extra);
  // Every phone's glare strip waits off the left of its screen; glare() sends one across.
  document.querySelectorAll(".ph-glare").forEach((el) => {
    tl.set(el, { xPercent: -140 }, 0);
  });
  const glare = (id, t) => {
    tl.fromTo(
      $(`${id}-glare`),
      { xPercent: -140 },
      {
        xPercent: 200,
        duration: 0.9,
        ease: "power2.out",
        immediateRender: false,
      },
      t
    );
  };
  // Page the screen up to its next image, like a swipe in the Feed.
  const pages = (id, count) => {
    for (let i = 1; i < count; i++)
      tl.set($(`${id}-s${i}`), { yPercent: 100 }, 0);
  };
  const swipe = (id, i, t) => {
    arrive(
      $(`${id}-s${i}`),
      { yPercent: 0 },
      { yPercent: -100 },
      t,
      0.45,
      0.17
    );
    arrive(
      $(`${id}-s${i + 1}`),
      { yPercent: 100 },
      { yPercent: 0 },
      t,
      0.45,
      0.17
    );
  };
  // Kinetic type: each word rises through its row's mask on its spoken word; marked words get a highlighter sweep.
  const type = (id, rows, from) =>
    rows.flat().forEach((w) => {
      const el = $(`${id}-w${w.i}`);
      const t = Math.max(from, w.at - 0.1);
      // A word due within 0.2 s of its shot's first frame is already set, so no cut lands on an empty type column.
      if (t - from >= 0.2) {
        tl.set(el, { yPercent: 118 }, 0);
        arrive(el, { yPercent: 118 }, { yPercent: 0 }, t, 0.3, 0.24);
      }
      if (w.mark) {
        tl.set($(`${id}-m${w.i}`), { scaleX: 0 }, 0);
        arrive(
          $(`${id}-m${w.i}`),
          { scaleX: 0 },
          { scaleX: 1 },
          t + 0.16,
          0.4,
          0.17
        );
      }
    });

  // 1 Noise: the Today list rushes past, faster and faster, inside the phone and in the columns behind it.
  push($("noise-cam"), S.noise, S.calm, 0.05);
  document.querySelectorAll(".stream").forEach((el, i) => {
    const far = [1100, 1500, 900, 1400, 1000][i % 5];
    tl.fromTo(
      el,
      { y: i % 2 ? 0 : -200 },
      {
        y: (i % 2 ? 0 : -200) - far,
        duration: S.calm - S.noise,
        ease: "power1.in",
      },
      S.noise
    );
  });
  const c = L.calm.phone;
  const parked = (extra) =>
    at(c.cx, c.cy, c.w, {
      rotationY: L.tall ? -14 : -22,
      rotationX: 10,
      rotation: -3,
      ...extra,
    });
  arrive(
    $("p-noise"),
    parked({ scale: (c.w / PH.w) * 1.06, autoAlpha: 1 }),
    parked(),
    S.noise,
    0.6
  );
  tl.fromTo(
    $("p-noise-s0"),
    { y: 0 },
    { y: -1650, duration: S.calm - S.noise, ease: "power1.in" },
    S.noise
  );
  type("t1", blocks["l1-0"], S.noise);

  // 2 Calm: a match cut. The phone holds its place; the list stops, the ground turns yellow, the Feed is on screen.
  push($("calm-cam"), S.calm, S.edition, 0.05);
  arrive(
    $("p-calm"),
    parked({ z: 260, autoAlpha: 1 }),
    parked(),
    S.calm,
    0.6,
    0.16
  );
  glare("p-calm", S.calm + 0.15);
  type("t2", blocks["l1-1"], S.calm);

  // 3 Edition: the screen pages on the line's own words.
  push($("edition-cam"), S.edition, S.close, 0.05);
  const e = L.edition.phone;
  arrive(
    $("p-ed"),
    at(e.cx - 60, e.cy + 20, e.w, {
      z: -120,
      rotationY: 30,
      rotationX: 8,
      autoAlpha: 1,
    }),
    at(e.cx, e.cy, e.w, {
      rotationY: L.tall ? 10 : 16,
      rotationX: 5,
      rotation: -1,
    }),
    S.edition,
    0.6
  );
  pages("p-ed", cues.l2.length + 2);
  cues.l2.forEach((cue, i) => {
    swipe("p-ed", i, cue.at);
  });
  // One more page, to the story the next shot opens on.
  swipe("p-ed", cues.l2.length, S.story);
  type("t3", blocks["l2-0"], S.edition);

  // 4 Showcase: a close, tilted pass across the story, a match cut to the share card on the beat (the two
  // headlines sit at the same place in the frame), then the wall of screens with the Feed lit in the middle.
  push($("show-cam"), S.close, S.caught, 0.04);
  const story = (extra) =>
    focusAt(W / 2, H / 2, L.close.w, L.close.focus, {
      rotationX: 16,
      rotation: -5,
      ...extra,
    });
  const share = (extra) =>
    focusAt(W / 2 + L.share.dx, H / 2, L.share.w, L.share.focus, {
      rotationX: 16,
      rotation: -5,
      ...extra,
    });
  const close = $("p-close");
  arrive(
    close,
    story({ z: 500, rotation: -3, autoAlpha: 1 }),
    story(),
    S.close,
    0.6
  );
  hide($("p-close-s0"), S.match);
  arrive(close, share({ z: 160 }), share(), S.match, 0.5);
  hide(close, S.wall);
  // The fade is for the story's footer line; the share card is whole in its frame.
  hide($("foot"), S.match);

  const wall = $("wall");
  tl.set(wall, { rotation: L.wall.rz, scale: L.wall.scale }, 0);
  tl.fromTo(
    wall,
    { x: 150, y: 100 },
    {
      x: -150,
      y: -100,
      duration: S.caught - S.wall,
      ease: "power1.out",
      immediateRender: false,
    },
    S.wall
  );
  // The wall is whole on its first frame; every tile settles the last few pixels together.
  document.querySelectorAll(".tile").forEach((el, i) => {
    const hot = i === L.wall.hot;
    arrive(
      el,
      { z: hot ? 20 : -70, autoAlpha: 1 },
      { z: hot ? 90 : 0 },
      S.wall,
      0.4,
      0.19
    );
  });

  // 5 Caught up: the Feed pages to its last card on the line's first word; punch in on the check.
  push($("caught-cam"), S.caught, S.langs, 0.05);
  const u = L.caught.phone;
  const up = $("p-up");
  arrive(
    up,
    at(u.cx + 60, u.cy + 20, u.w, {
      z: -120,
      rotationY: -30,
      rotationX: 8,
      autoAlpha: 1,
    }),
    at(u.cx, u.cy, u.w, {
      rotationY: L.tall ? -10 : -16,
      rotationX: 5,
      rotation: 1,
    }),
    S.caught,
    0.6
  );
  pages("p-up", 2);
  cues.l3.forEach((cue, i) => {
    swipe("p-up", i, cue.at);
  });
  const pu = L.caught.punch;
  const punched = (extra) =>
    focusAt(pu.cx, pu.at, pu.w, pu.focus, {
      rotationY: L.tall ? -6 : -12,
      rotationX: 8,
      rotation: 2,
      ...extra,
    });
  arrive(up, punched({ z: -500 }), punched(), S.punch, 0.55, 0.17);
  glare("p-up", S.punch + 0.25);
  type("t5", blocks["l3-0"], S.caught);

  // 6 Two languages: two phones rise either side of the semicolon; both page on the beat.
  push($("langs-cam"), S.langs, S.flash, 0.05);
  ["p-la", "p-lb"].forEach((id, i) => {
    const q = L.langs.phones[i];
    arrive(
      $(id),
      at(q.cx, q.cy + 70, q.w, {
        rotationY: q.ry * 1.8,
        rotationX: 14,
        rotation: q.rz,
        autoAlpha: 1,
      }),
      at(q.cx, q.cy, q.w, { rotationY: q.ry, rotationX: 6, rotation: q.rz }),
      S.langs,
      0.6 + i * 0.15,
      0.16
    );
    pages(id, 2);
    swipe(id, 0, S.swap + i * 0.08);
  });
  tl.set($("semi"), { autoAlpha: 0 }, 0);
  arrive(
    $("semi"),
    { scale: 0.8, rotation: -10, autoAlpha: 1 },
    { scale: 1, rotation: 0 },
    S.langs,
    0.5,
    0.19
  );
  type("t6a", blocks["l4-0"], S.langs);
  type("t6b", blocks["l4-1"], S.langs);

  // 7 Flash: one phone turns to face the lens while its screen cuts through the app on the eighth notes and
  // holds on "caught up" for the last beat; the yellow disc behind it grows into the end card.
  const f = L.flash;
  push($("flash-cam"), S.flash, S.end, 0.03);
  // Moves from the first frame and is still moving on the last: part linear, part ease-out.
  const turn = (p) => 0.6 * p + 0.4 * (1 - (1 - p) ** 3);
  tl.fromTo(
    $("p-flash"),
    at(f.cx, f.cy, f.w * 0.9, {
      rotationY: -26,
      rotationX: 10,
      rotation: -5,
      autoAlpha: 1,
    }),
    {
      ...at(f.cx, f.cy, f.w),
      duration: S.end - S.flash,
      ease: turn,
      immediateRender: false,
    },
    S.flash
  );
  const screens = document.querySelectorAll("#p-flash .ph-img").length;
  for (let i = 0; i < screens - 1; i++)
    hide($(`p-flash-s${i}`), S.flash + 0.25 * (i + 1));
  tl.set($("flash-disc"), { scale: 1.4 }, 0);
  tl.fromTo(
    $("flash-disc"),
    { scale: 1.4 },
    {
      scale: Math.hypot(W, H) / 380,
      duration: S.end - S.flash,
      ease: "power1.in",
      immediateRender: false,
    },
    S.flash
  );

  // 8 End card: hard cut on the drop; "/ios" gets its ink block on "slash".
  push($("end-cam"), S.end, TOTAL, 0.04);
  const n = L.end.phone;
  arrive(
    $("p-end"),
    at(n.cx + (L.tall ? 0 : 200), n.cy + (L.tall ? 300 : 40), n.w, {
      z: -300,
      rotationY: n.ry - 26,
      rotationX: n.rx,
      rotation: n.rz,
      autoAlpha: 1,
    }),
    at(n.cx, n.cy, n.w, { rotationY: n.ry, rotationX: n.rx, rotation: n.rz }),
    S.end,
    0.8,
    0.15
  );
  glare("p-end", S.end + 0.6);
  arrive(
    $("end-logo"),
    { scale: 0.55, rotation: -12 },
    { scale: 1, rotation: 0 },
    S.end,
    0.5,
    0.19
  );
  // The link is on the cut's first frame; the two lines under it follow.
  arrive($("end-url"), { y: 60 }, { y: 0 }, S.end, 0.5);
  ["end-sub", "end-note"].forEach((id, i) => {
    tl.set($(id), { autoAlpha: 0 }, 0);
    arrive(
      $(id),
      { y: 50, autoAlpha: 0 },
      { y: 0, autoAlpha: 1 },
      S.end + 0.1 * (i + 1),
      0.5
    );
  });
  // "/ios": a yellow-on-ink copy wipes in over the ink-on-yellow one, so the link reads on every frame.
  tl.set($("end-mk"), { clipPath: "inset(0% 100% 0% 0%)" }, 0);
  arrive(
    $("end-mk"),
    { clipPath: "inset(0% 100% 0% 0%)" },
    { clipPath: "inset(0% 0% 0% 0%)" },
    slash,
    0.35,
    0.19
  );

  // Grain: the tile jumps to a new offset every second frame, derived from the frame index.
  const grain = $("grain");
  for (let i = 0; i * 2 < TOTAL * FPS; i++)
    tl.set(
      grain,
      { x: ((i * 73) % 128) - 64, y: ((i * 151) % 128) - 64 },
      (i * 2) / FPS
    );

  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
})();
