// hook: the short cut. Inlined by scripts/cuts.mjs after scripts/cuts-lib.js.
const { cue } = CFG;

// 1 Scroll: the list rushes past full frame; the question builds in yellow blocks, each on its spoken word, and
// stays whole until the cut.
push($("scroll-cam"), S.scroll, S.stop, 0.06);
document.querySelectorAll("#s-scroll .stream").forEach((el, i) => {
  const far = [2600, 3400, 2900, 3100][i % 4];
  tl.fromTo(
    el,
    { y: i % 2 ? 0 : -300 },
    {
      y: (i % 2 ? 0 : -300) - far,
      duration: S.stop - S.scroll,
      ease: "power2.in",
    },
    S.scroll
  );
});
cue.slams.forEach((s, i) => {
  arrive(
    $(s.id),
    { scale: 1.12, autoAlpha: 1 },
    { scale: 1 },
    i ? s.at - 0.067 : S.scroll,
    0.3,
    0.24
  );
});

// 2 Stop: hard cut, the phone slams in with the Feed cover; its four top stories lift off the glass one a beat
// and stay up, rising without growing so the four keep their gaps.
push($("stop-cam"), S.stop, S.ranked, 0.05);
arrive(
  $("p-stop"),
  place(L.stop.phone, { z: 560, autoAlpha: 1 }),
  place(L.stop.phone),
  S.stop,
  0.5,
  0.2
);
glare("p-stop", S.stop + 0.2);
cue.rows.forEach((t, i) => {
  lift(`top-${i}`, t, undefined, 60, L.dx, 1);
});
type("t2a", S.stop);
type("t2b", S.stop);

// 3 to 5: three close passes, one bar each, under one spoken sentence and its last word.
const pass = (name, id, q, tid, a, b) => {
  push($(`${name}-cam`), a, b, 0.06);
  arrive(
    $(id),
    place(q, { z: 260, rotation: (q.rz ?? 0) * 2.4, autoAlpha: 1 }),
    place(q),
    a,
    0.5,
    0.18
  );
  glare(id, a + 0.25);
  type(tid, a);
};
pass("ranked", "p-a", L.pass.a, "t3a", S.ranked, S.summed);
pass("summed", "p-b", L.pass.b, "t3b", S.summed, S.done);
pass("done", "p-c", L.pass.c, "t3c", S.done, S.end);

endCard(S.end, cue.slash ?? S.end + 1.2);
