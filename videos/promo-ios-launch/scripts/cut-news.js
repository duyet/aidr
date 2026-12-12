// news: from the day's 70 stories to the top 8. Inlined by scripts/cuts.mjs after scripts/cuts-lib.js.
const { cue } = CFG;

// 1 Flood: the Today list's rows rush past in columns while the count runs up to 70.
push($("flood-cam"), S.flood, S.eight, 0.06);
document.querySelectorAll("#s-flood .stream").forEach((el, i) => {
  const far = [1500, 2100, 1200, 1900, 1400][i % 5];
  // The list is already moving on frame 0 and speeds up into the cut.
  tl.fromTo(
    el,
    { y: i % 2 ? 0 : -300 },
    {
      y: (i % 2 ? 0 : -300) - far,
      duration: S.eight - S.flood,
      ease: (p) => 0.25 * p + 0.75 * p * p * p,
    },
    S.flood
  );
});
{
  const el = $("count"),
    o = { v: 31 };
  // The count reaches 70 as the voice says it.
  tl.fromTo(
    o,
    { v: 31 },
    {
      v: 70,
      duration: cue.seventy + 0.1 - S.flood,
      ease: "power2.out",
      immediateRender: false,
      onUpdate: () => {
        el.textContent = String(Math.round(o.v));
      },
    },
    S.flood
  );
}
type("t1", S.flood);

// 2 Eight: the phone slams in with the Feed cover; "8" takes the count's place; the four top stories lift off the
// glass four frames apart.
push($("eight-cam"), S.eight, S.rank, 0.05);
arrive(
  $("p-eight"),
  place(L.eight, { z: 520, autoAlpha: 1 }),
  place(L.eight),
  S.eight,
  0.55,
  0.19
);
glare("p-eight", S.eight + 0.25);
tl.set($("eight"), { transformOrigin: "0% 85%" }, 0);
arrive($("eight"), { scale: 1.3 }, { scale: 1 }, S.eight, 0.45, 0.2);
// They stay up, so they rise without growing: four rows that keep their gaps.
cue.rows.forEach((t, i) => {
  lift(`top-${i}`, t, undefined, 60, L.dx, 1);
});
type("t2", S.eight);

// 3 Rank: rows 01 to 03 leave the list as cards, one a beat. Then 02 and 03 go, story 01 opens in the phone beside
// its card, and the phone moves in on the row that names its sources.
push($("rank-cam"), S.rank, S.caught, 0.04);
enter("p-rank", L.rank.phone, S.rank);
cue.cards.forEach((t, i) => {
  const el = $(`card-${i}`);
  tl.set(el, { autoAlpha: 0 }, 0);
  // Each card starts over its own row in the phone, at the row's size, and flies to its place.
  arrive(
    el,
    { ...cue.from[i], rotation: 0, autoAlpha: 1 },
    { x: 0, y: 0, scale: 1, rotation: 0 },
    t,
    0.55
  );
  // In 9:16 card 01 would sit on the story's status bar, so it leaves with the others, before the phone comes up.
  if (i || L.tall) {
    const out = cue.story - (L.tall ? 0.5 : 0.3) + i * 0.07;
    leave(el, { x: 0 }, { x: W }, out, 0.4);
    tl.set(el, { autoAlpha: 0 }, out + 0.4);
  }
});
// 16:9: card 01 moves down the column the other two cards left empty, once the story has started to open.
if (!L.tall) arrive($("card-0"), { y: 0 }, { y: 190 }, cue.story + 0.2, 0.6);
slide("p-rank", 0, cue.story);
// The phone follows the slide; the story pose is reached as the move to the sources row starts.
move(
  "p-rank",
  L.rank.phone,
  L.rank.story,
  cue.story + 0.15,
  cue.sources - cue.story - 0.15,
  0.2
);
move("p-rank", L.rank.story, L.rank.sources, cue.sources, 0.6, 0.16);
type("t3", S.rank);

// 4 Caught up: the Feed pages from its cover to a story, then to its last card on "caught"; punch in on the check.
push($("caught-cam"), S.caught, S.end, 0.05);
enter("p-up", L.caught.phone, S.caught);
swipe("p-up", 0, cue.page);
swipe("p-up", 1, cue.done);
move("p-up", L.caught.phone, L.caught.punch, cue.punch, 0.7, 0.15);
glare("p-up", cue.punch + 0.3);
type("t4", S.caught);

endCard(S.end, cue.slash ?? S.end + 1.5);
