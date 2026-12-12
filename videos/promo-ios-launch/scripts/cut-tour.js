// tour: the app's features one after another. Inlined by scripts/cuts.mjs after scripts/cuts-lib.js.
const { cue, vi } = CFG;

// 1 Feed: the phone is on frame 0 and the Feed pages up under the line.
push($("feed-cam"), S.feed, S.today, 0.05);
enter("p-feed", L.feed.phone, S.feed, { z: 100 }, 0.7);
cue.feed.forEach((t, i) => {
  swipe("p-feed", i, t);
});
type("t1", S.feed);

// 2 Today: the top three rows lift off the list. Search arrives as the voice says it; a bar later a topic chip
// filters the list. The screen swaps on the frame each punch-in starts.
push($("today-cam"), S.today, S.share, 0.05);
enter("p-today", L.today.phone, S.today);
[0, 1, 2].forEach((i) => {
  lift(
    `row-${i}`,
    S.today + 0.25 + i * 0.1,
    cue.find - 0.65 + i * 0.07,
    60,
    L.today.dx,
    1.03
  );
});
type("t2a", S.today);
// The line changes on the frame the screen does.
tl.set($("t2b"), { autoAlpha: 0 }, 0);
tl.set($("t2a"), { autoAlpha: 0 }, cue.find - 0.1);
tl.set($("t2b"), { autoAlpha: 1 }, cue.find - 0.1);
type("t2b", cue.find - 0.1);
swap("p-today", 0, cue.find - 0.1);
move("p-today", L.today.phone, L.today.search, cue.find - 0.1);
swap("p-today", 1, cue.chip);
move("p-today", L.today.search, L.today.chips, cue.chip);

// 3 Share: a story, the Share as image sheet, another background, and the exported card leaves the phone for the
// space under the line.
push($("share-cam"), S.share, S.archive, 0.05);
enter("p-share", L.share.phone, S.share);
swap("p-share", 0, cue.sheet);
swap("p-share", 1, cue.blue);
move("p-share", L.share.phone, L.share.out, cue.card, 0.6, 0.15);
{
  const c = L.share.card,
    q = L.share.phone,
    h = (c.w * 1350) / 1080;
  tl.set($("shared"), { autoAlpha: 0 }, 0);
  // It leaves from the sheet's own card and stays under the line the whole way.
  arrive(
    $("shared"),
    {
      x: q.cx - c.w / 2,
      y: q.cy - h / 2 - 80,
      z: 30,
      scale: 0.6,
      rotation: 0,
      autoAlpha: 1,
    },
    { x: c.cx - c.w / 2, y: c.cy - h / 2, z: 140, scale: 1, rotation: c.rz },
    cue.card,
    0.6
  );
}
type("t3", S.share);

// 4 Weeks, then the Calendar tab on "or", then a day's edition and a punch-in on it.
push($("archive-cam"), S.archive, S.notify, 0.05);
enter("p-arch", L.archive.phone, S.archive);
swap("p-arch", 0, cue.cal);
swap("p-arch", 1, cue.day);
move("p-arch", L.archive.phone, L.archive.day, cue.day + 0.4);
type("t4", S.archive);

// 5 to 8: four quick shots, each punched in on the row that says it, each phone from another side.
const quick = (name, id, tid, a, b, from) => {
  push($(`${name}-cam`), a, b, 0.05);
  enter(id, L[name].phone, a, from, 0.55);
  type(tid, a);
};
quick("notify", "p-notify", "c1", S.notify, S.offline, { dy: 260 });
quick("offline", "p-off", "c2", S.offline, S.lang, { dx: -260 });
// English: the line that says it lifts off the screen.
if (!vi) lift("off-line", S.offline + 0.3, undefined, 60, 70, 1.12);
quick("lang", "p-lang", "c3", S.lang, S.signin, { dx: 260, rotation: 5 });
swap("p-lang", 0, cue.flip);
quick(
  "signin",
  "p-sign",
  "c4",
  S.signin,
  S.end,
  L.tall ? { dy: 260 } : { dy: -200, z: 200 }
);

endCard(S.end, cue.slash ?? S.end + 1.5);
