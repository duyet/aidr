import { BACKGROUNDS } from "./background.mjs";
import { CHOREOGRAPHIES } from "./choreography.mjs";
import { INTROS } from "./intro.mjs";
import { LAYOUTS } from "./layout.mjs";
import { TRANSITIONS } from "./transition.mjs";

export const AXES = {
  intro: INTROS,
  transition: TRANSITIONS,
  background: BACKGROUNDS,
  choreography: CHOREOGRAPHIES,
};
export { LAYOUTS };

const byId = (list) => Object.fromEntries(list.map((e) => [e.id, e]));
const INDEX = {
  ...Object.fromEntries(
    Object.entries(AXES).map(([axis, list]) => [axis, byId(list)])
  ),
  layout: byId(LAYOUTS),
};

export function entry(axis, id) {
  const e = INDEX[axis]?.[id];
  if (!e) throw new Error(`look registry: no ${axis} "${id}"`);
  return e;
}

function chosen(look) {
  const layouts = [...new Set(Object.values(look.layouts))].sort();
  return {
    day: Object.keys(AXES).map((axis) => entry(axis, look[axis])),
    layouts: layouts.map((id) => entry("layout", id)),
  };
}

export function lookCss(look) {
  const { day, layouts } = chosen(look);
  return [...layouts, ...day]
    .map((e) => e.css ?? "")
    .filter(Boolean)
    .join("");
}

export function lookScript(look) {
  const { layouts } = chosen(look);
  const fn = (axis) => entry(axis, look[axis]).motion;
  const layoutFns = layouts
    .filter((e) => e.motion)
    .map((e) => `${JSON.stringify(e.id)}:${e.motion}`)
    .join(",");
  return `window.__LOOK={intro:${fn("intro")},transition:${fn("transition")},choreography:${fn("choreography")},layouts:{${layoutFns}}};`;
}
