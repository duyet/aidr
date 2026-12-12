import { LAYOUTS as LAYOUT_ENTRIES, AXES as REGISTRY } from "./looks/index.mjs";
import { parseWeek } from "./week.mjs";

const AXES = Object.fromEntries(
  Object.entries(REGISTRY).map(([axis, list]) => [
    axis,
    {
      ids: list.map((e) => e.id),
      auto: list.filter((e) => e.auto).map((e) => e.id),
    },
  ])
);
const PIN_ONLY = ["accent"];
const PAIR = ["transition", "background"];
const LAYOUTS = Object.fromEntries(
  LAYOUT_ENTRIES.map(({ id, image, max, suits }) => [id, { image, max, suits }])
);
export const MONEY = /\$[\d.,]+\s?[KMBT]?\b/;

const DAY = 86400000;
const mod = (a, n) => ((a % n) + n) % n;

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

function shuffle(ids, seed) {
  const out = [...ids];
  let x = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const j = (x >>> 0) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function dayNumber(key) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(key))
    return Date.parse(`${key}T00:00:00Z`) / DAY;
  const week = /^week-(\d{4}-W\d{2})$/.exec(key ?? "")?.[1];
  if (week)
    return Math.floor(
      Date.parse(`${parseWeek(week).start}T00:00:00Z`) / DAY / 7
    );
  throw new Error(`look key "${key}": expected YYYY-MM-DD or week-YYYY-Www`);
}

export function rotate(list, day, axis) {
  const ids = [...list].sort();
  const n = ids.length;
  if (n < 3) return ids[mod(day + fnv(axis), n)];
  const cycle = (c) => shuffle(ids, fnv(`${axis}:${c}`));
  const c = Math.floor(day / n);
  const p = cycle(c);
  if (p[0] === cycle(c - 1)[n - 1]) [p[0], p[1]] = [p[1], p[0]];
  return p[day - c * n];
}

export function rotatePair(listA, listB, day, axisA, axisB) {
  const n = listA.length;
  if (n < 3 || listB.length !== n)
    throw new Error(
      `rotatePair needs two pools of the same size >= 3, got ${n} and ${listB.length}`
    );
  const [a, b] = [
    shuffle([...listA].sort(), fnv(axisA)),
    shuffle([...listB].sort(), fnv(axisB)),
  ];
  return [a[mod(day, n)], b[mod(day + Math.floor(day / n), n)]];
}

export const thumbStory = ({ stories = [], thumb }) =>
  stories.find((s) => s.rank === (thumb?.story ?? 1)) ?? stories[0];

export function coverStory(script) {
  const stories = script.stories ?? [];
  const thumb = thumbStory(script);
  const pictured = (s) => s?.images?.length > 0;
  return pictured(thumb) ? thumb : (stories.find(pictured) ?? thumb);
}

export function sceneProblem(id, images, history) {
  if (typeof id !== "string" || !Object.hasOwn(LAYOUTS, id))
    return `is not a scene; use ${Object.keys(LAYOUTS).join(" | ")}`;
  const scene = LAYOUTS[id];
  if (scene.image && images === 0) return "needs an image";
  if (history.filter((h) => h === id).length >= scene.max)
    return `is already shown ${scene.max} time${scene.max > 1 ? "s" : ""}`;
  if (history.at(-1) === id && history.at(-2) === id)
    return "would be the third in a row";
  return "";
}

function chooseLayouts(script, edition) {
  const layouts = {};
  const notes = [];
  const history = [];
  const cover = script.thumb ? coverStory(script) : undefined;
  for (const [index, story] of (script.stories ?? []).entries()) {
    const { rank, layout: pin } = story;
    const images = story.images?.length ?? 0;
    const facts = {
      index,
      images,
      money: MONEY.test(
        edition.stories?.find((s) => s.rank === rank)?.text ?? ""
      ),
      cover: story === cover,
    };
    const fits = (id) => images > 0 || !LAYOUTS[id].image;
    let id;
    if (pin !== undefined) {
      if (!LAYOUTS[pin])
        throw new Error(
          `script.stories rank ${rank} layout "${pin}": unknown; use ${Object.keys(LAYOUTS).join(" | ")}`
        );
      if (fits(pin)) id = pin;
    }
    if (!id && story.scene !== undefined) {
      const why = sceneProblem(story.scene, images, history);
      if (!why) id = story.scene;
      else
        notes.push(
          `story ${rank}: scene ${JSON.stringify(story.scene)} ${why}; chose by fit`
        );
    }
    if (!id) {
      const eligible = Object.entries(LAYOUTS)
        .map(([p, { suits }]) => [p, suits(facts)])
        .filter(
          ([p, score]) =>
            score > 0 &&
            fits(p) &&
            history.filter((h) => h === p).length < LAYOUTS[p].max
        )
        .sort((a, b) => b[1] - a[1])
        .map(([p]) => p);
      id =
        eligible.find((p) => !(history.at(-1) === p && history.at(-2) === p)) ??
        eligible[0];
      if (pin !== undefined)
        notes.push(
          `story ${rank}: layout "${pin}" needs an image; chose ${id}`
        );
    }
    layouts[rank] = id;
    history.push(id);
  }
  return { layouts, notes };
}

export function resolveLook(script, edition) {
  const pin = script.theme ?? {};
  for (const [axis, id] of Object.entries(pin)) {
    if (PIN_ONLY.includes(axis)) continue;
    if (!AXES[axis])
      throw new Error(
        `script.theme.${axis}: unknown; theme takes ${[...Object.keys(AXES), ...PIN_ONLY].join(", ")}`
      );
    if (!AXES[axis].ids.includes(id))
      throw new Error(
        `script.theme.${axis} "${id}": unknown; use ${AXES[axis].ids.join(" | ")}`
      );
  }
  const day = dayNumber(edition.date);
  const paired = PAIR.every((axis) => !(axis in pin));
  const joint = paired
    ? rotatePair(AXES[PAIR[0]].auto, AXES[PAIR[1]].auto, day, ...PAIR)
    : [];
  const look = Object.fromEntries(
    Object.entries(AXES).map(([axis, { auto }]) => [
      axis,
      pin[axis] ??
        (paired && PAIR.includes(axis)
          ? joint[PAIR.indexOf(axis)]
          : rotate(auto, day, axis)),
    ])
  );
  return {
    ...look,
    ...(pin.accent ? { accent: pin.accent } : {}),
    ...chooseLayouts(script, edition),
  };
}
