import { dayNumber, rotate } from "../look.mjs";
import { entry } from "./index.mjs";

export const SFX = {
  chime: { peak: 0.42, level: -23.9 },
  "click-soft": { peak: 0.055, level: -25.8 },
  "impact-bass-1": { peak: 0.07, level: -4 },
  "impact-bass-2": { peak: 0.085, level: -1.7 },
  "key-press": { peak: 0.07, level: -36.3 },
  ping: { peak: 0.325, level: -23.6 },
  pop: { peak: 0.12, level: -21.2 },
  sparkle: { peak: 0.05, level: -6.3 },
  whoosh: { peak: 0.16, level: -15.2 },
  "whoosh-cinematic": { peak: 2.445, level: -9.5 },
};

export const POOLS = {
  open: ["impact-bass-2", "impact-bass-1"],
  storyIn: ["whoosh"],
  rankHit: ["impact-bass-1", "impact-bass-2"],
  statHit: ["ping", "pop"],
  tick: ["click-soft", "key-press"],
  outro: ["chime", "sparkle"],
};

export const BED = {
  duration: 180,
  starts: { daily: [0, 16, 24, 32, 40, 48, 56], weekly: [0, 16, 24] },
};

export function bedStartFor(start, total) {
  return Math.max(
    0,
    ...BED.starts.daily.filter((s) => s <= start && s + total <= BED.duration)
  );
}

export function bedStartOf(introId, kind = "daily") {
  const bed = entry("intro", introId).bed;
  if (!BED.starts.daily.includes(bed))
    throw new Error(
      `intro "${introId}": bed ${bed} is not a phrase start in BED.starts.daily`
    );
  return Math.max(...BED.starts[kind].filter((s) => s <= bed));
}

export function soundFor(dateKey, look) {
  const day = dayNumber(dateKey);
  const kind = dateKey.startsWith("week-") ? "weekly" : "daily";
  return {
    sfx: Object.fromEntries(
      Object.entries(POOLS).map(([cue, pool]) => [
        cue,
        rotate(pool, day, `sfx:${cue}`),
      ])
    ),
    bedStart: bedStartOf(look.intro, kind),
  };
}

export function gainFor(cue, name) {
  return 10 ** ((SFX[POOLS[cue][0]].level - SFX[name].level) / 20);
}

export function cuesFor({ wipes, stories, outro }, introCues) {
  return [
    ["open", 0.25, 1.0],
    ...wipes.map((w) => ["storyIn", w.hit, 0.8]),
    ...stories.map((s) => ["rankHit", s.rankAt, 0.55]),
    ...stories.map((s) => ["statHit", s.statAt, 0.5]),
    ["outro", outro.hit, 0.8],
    ...introCues,
  ];
}
