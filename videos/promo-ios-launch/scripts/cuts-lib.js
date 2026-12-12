// Shared timeline helpers for the later cuts (tour, news, hook). Inlined by scripts/cuts.mjs after "const CFG = {...}"
// and before the cut's own timeline (scripts/cut-<name>.js). Seek-safe: one paused timeline, fromTo with explicit
// from-states, no repeats, no randomness, transforms and paint only.
const { W, H, S, L, TOTAL, FPS, PH, WIN, T } = CFG;
const tl = gsap.timeline({ paused: true });
// Every tween and set starts a tenth of a millisecond before its frame. A start that equals a frame's time to the last
// bit (3.7666666666666666 s, frame 113) was skipped for good when the renderer stepped through the frames in order:
// the row it lifted never appeared in the MP4, though a snapshot of the same time showed it.
{
  const early = (t) =>
    typeof t === "number" && t > 0 ? Math.round(t * FPS) / FPS - 1e-4 : t;
  const set = tl.set.bind(tl),
    fromTo = tl.fromTo.bind(tl);
  tl.set = (el, vars, at) => set(el, vars, early(at));
  tl.fromTo = (el, from, to, at) => fromTo(el, from, to, early(at));
}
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
// One linear move for a whole shot: the camera push, or a phone that keeps turning.
const drift = (el, from, to, a, b) =>
  tl.fromTo(
    el,
    from,
    { ...to, duration: b - a, ease: "none", immediateRender: false },
    a
  );
const push = (el, a, b, amount = 0.04) =>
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
const place = (q, extra = {}) =>
  q.focus === undefined
    ? at(q.cx, q.cy, q.w, {
        rotationY: q.ry ?? 0,
        rotationX: q.rx ?? 0,
        rotation: q.rz ?? 0,
        ...extra,
      })
    : focusAt(q.cx, q.cy, q.w, q.focus, {
        rotationY: q.ry ?? 0,
        rotationX: q.rx ?? 0,
        rotation: q.rz ?? 0,
        ...extra,
      });
// A phone comes in: from a turned, pushed-back pose to its place; "from" can shift where it starts (dx, dy in px).
const enter = (id, q, t, { dx = 0, dy = 0, ...from } = {}, dur = 0.6) =>
  arrive(
    $(id),
    place(
      { ...q, cx: q.cx + dx, cy: q.cy + dy },
      {
        z: -160,
        rotationY: (q.ry ?? 0) + (q.cx > W / 2 ? -18 : 18),
        rotationX: (q.rx ?? 0) + 4,
        autoAlpha: 1,
        ...from,
      }
    ),
    place(q),
    t,
    dur
  );
// A move to another pose in the same shot (a punch-in).
const move = (id, from, to, t, dur = 0.55, k = 0.17) =>
  arrive($(id), place(from), place(to), t, dur, k);

document.querySelectorAll(".ph-glare").forEach((el) => {
  tl.set(el, { xPercent: -140 }, 0);
});
const glare = (id, t) =>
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

// A phone's screens are stacked, first on top. Three ways to the next one, none of which moves the status bar:
// page up like a swipe in the Feed. The two captures slide inside a window between the status bar and the tab bar;
// the screen under it is already the next one, so both bars change on the swipe's first frame and stay put.
const swipe = (id, i, t) => {
  tl.set($(`${id}-win${i}`), { autoAlpha: 1 }, t);
  // The bars become the next screen's four frames in, when the seam is mid-screen.
  tl.set($(`${id}-s${i}`), { autoAlpha: 0 }, t + 0.133);
  // Each capture sits in a pane as tall as the window, so its own status bar and tab bar never slide into view.
  arrive($(`${id}-wa${i}`), { y: 0 }, { y: -WIN.h }, t, 0.45, 0.17);
  arrive($(`${id}-wb${i}`), { y: WIN.h }, { y: 0 }, t, 0.45, 0.17);
  tl.set($(`${id}-win${i}`), { autoAlpha: 0 }, t + 0.45);
};
// Push in from the right, like a story opening: the same window, down to the bottom of the screen.
const slide = (id, i, t) => {
  tl.set($(`${id}-win${i}`), { autoAlpha: 1 }, t);
  tl.set($(`${id}-s${i}`), { autoAlpha: 0 }, t);
  arrive($(`${id}-wa${i}`), { x: 0 }, { x: -0.3 * WIN.w }, t, 0.45, 0.17);
  arrive($(`${id}-wb${i}`), { x: WIN.w }, { x: 0 }, t, 0.45, 0.17);
  tl.set($(`${id}-win${i}`), { autoAlpha: 0 }, t + 0.45);
};
// Or swap on one frame, for a change inside the same screen (a tab, a filter, a sheet, a menu): the app's own
// change is near instant, and a dissolve between two dense screens is unreadable.
const swap = (id, i, t) => tl.set($(`${id}-s${i}`), { autoAlpha: 0 }, t);

// A piece of the screen lifts off the glass: .pop elements sit over the screen, cut from the same capture.
const lift = (id, t, back, z = 140, dx = 0, scale = 1.08) => {
  const el = $(id);
  tl.set(el, { autoAlpha: 0 }, 0);
  arrive(
    el,
    { z: 0, x: 0, scale: 1, autoAlpha: 1 },
    { z, x: dx, scale },
    t,
    0.45,
    0.17
  );
  if (back !== undefined) {
    arrive(el, { z, x: dx, scale }, { z: 0, x: 0, scale: 1 }, back, 0.35, 0.19);
    tl.set(el, { autoAlpha: 0 }, back + 0.35);
  }
};

// Kinetic type: each word rises through its row's mask at its time; marked words get a highlighter sweep.
const type = (id, from) =>
  T[id].flat().forEach((w) => {
    const el = $(`${id}-w${w.i}`);
    const t = Math.max(from, w.at - 0.1);
    // A word due within 0.2 s of its shot's first frame is already set, so no cut lands on an empty type column.
    if (t - from >= 0.2) {
      tl.set(el, { yPercent: 118 }, 0);
      arrive(el, { yPercent: 118 }, { yPercent: 0 }, t, 0.3, 0.24);
    }
    // A marked word that is already set on the cut has its marker whole on that frame; one that rises gets the sweep.
    if (w.mark && t - from >= 0.2) {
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
// A block that gives way to the next one in the same shot: every word drops back under its mask.
const typeOut = (id, t) =>
  T[id].flat().forEach((w) => {
    arrive(
      $(`${id}-w${w.i}`),
      { yPercent: 0 },
      { yPercent: -118 },
      t,
      0.3,
      0.24
    );
  });
// An exit speeds up as it goes: it leaves, it does not park.
const leave = (el, from, to, at, dur = 0.4) =>
  tl.fromTo(
    el,
    from,
    { ...to, duration: dur, ease: "power2.in", immediateRender: false },
    at
  );

// End card: hard cut on the drop; "/ios" gets its ink block on the spoken "slash" (or a beat in, when no one says it).
const endCard = (t, mark) => {
  push($("end-cam"), t, TOTAL, 0.04);
  const n = L.end.phone;
  // The link is on the cut's first frame; the logo and the phone follow two frames apart.
  arrive($("end-url"), { y: 60 }, { y: 0 }, t, 0.5);
  tl.set($("end-logo"), { autoAlpha: 0 }, 0);
  arrive(
    $("end-logo"),
    { scale: 0.55, rotation: -12, autoAlpha: 1 },
    { scale: 1, rotation: 0 },
    t + 0.067,
    0.5,
    0.19
  );
  // The phone comes in from outside the frame, so it never pops on mid-picture.
  arrive(
    $("p-end"),
    place(n, {
      x: n.cx - PH.w / 2 + (L.tall ? 0 : 640),
      y: n.cy - PH.h / 2 + (L.tall ? 900 : 60),
      z: -200,
      rotationY: n.ry - 26,
      autoAlpha: 1,
    }),
    place(n),
    t + 0.133,
    0.8,
    0.15
  );
  glare("p-end", t + 0.7);
  ["end-sub", "end-note"].forEach((id, i) => {
    tl.set($(id), { autoAlpha: 0 }, 0);
    arrive(
      $(id),
      { y: 50, autoAlpha: 0 },
      { y: 0, autoAlpha: 1 },
      t + 0.2 + 0.1 * i,
      0.5
    );
  });
  tl.set($("end-mk"), { clipPath: "inset(0% 100% 0% 0%)" }, 0);
  arrive(
    $("end-mk"),
    { clipPath: "inset(0% 100% 0% 0%)" },
    { clipPath: "inset(0% 0% 0% 0%)" },
    mark,
    0.35,
    0.19
  );
};

// Grain: the tile jumps to a new offset every second frame, derived from the frame index.
const finish = () => {
  const grain = $("grain");
  for (let i = 0; i * 2 < TOTAL * FPS; i++)
    tl.set(
      grain,
      { x: ((i * 73) % 128) - 64, y: ((i * 151) % 128) - 64 },
      (i * 2) / FPS
    );
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
};
