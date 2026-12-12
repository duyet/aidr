// Release-film scene layouts beyond the default capture window. A film.json scene may name one with `layout`; the
// ids are the daily look registry's (videos/daily-news/scripts/looks/layout.mjs), so a name means the same thing in
// both films. The release film draws each one itself: the daily CSS targets the daily story DOM.
//   poster     the cover scene: the copy in ink on a flat yellow panel, the capture on the paper side
//   statement  no capture: the scene's title centred in large italic serif with the marker, the rows under it
// No scene uses a paint filter (blur, drop-shadow): software Chrome repaints it on every 4K frame (#962).
import { LAYOUTS } from "../../daily-news/scripts/looks/layout.mjs";

/** `capture`: the scene shows the page screenshot, so it needs `shot` on disk. */
export const SCENE_LAYOUTS = {
  window: { capture: true },
  poster: { capture: true },
  statement: { capture: false },
};

/** The layout a scene asks for (default: the capture window); an id the registry or the release film lacks fails the build. */
export function sceneLayout(id, where) {
  if (id === undefined) return "window";
  const known = LAYOUTS.map((l) => l.id);
  if (!known.includes(id) || id === "window" || !(id in SCENE_LAYOUTS))
    throw new Error(
      `${where} layout "${id}": unknown; use ${Object.keys(SCENE_LAYOUTS)
        .filter((l) => l !== "window" && known.includes(l))
        .join(" | ")}, or leave it out for the capture window`
    );
  return id;
}

/** The capture window of a scene: the format's default, or the poster's, which sits on the paper side of the panel. */
export function windowFor(layout, fmt, base) {
  if (layout !== "poster") return base;
  return fmt === "9x16"
    ? { left: 80, top: 250, w: 920, h: 620, bar: 48 }
    : { left: 940, top: 190, w: 900, h: 700, bar: 52 };
}

export const SCENE_CSS = `
      /* poster: ink on a flat yellow panel, the capture beside it */
      .p-panel { position: absolute; background: #f5c518; }
      .f-16x9 .p-panel { left: 0; top: 0; width: 860px; height: 1080px; }
      .f-9x16 .p-panel { left: 0; top: 920px; width: 1080px; height: 1000px; }
      .l-poster .chrome-top, .l-poster .num, .l-poster .num .of, .l-poster .label, .l-poster .row .k { color: #0a0a0a; }
      .l-poster .rows, .l-poster .row { border-color: #0a0a0a; }
      .l-poster .hl { background: #f7f7f5; }
      .l-poster .title { font-size: 68px; }
      .f-16x9 .l-poster .left { width: 640px; }
      .f-9x16 .l-poster .left { top: 950px; }
      .f-9x16 .l-poster .num { font-size: 72px; }
      .f-9x16 .l-poster .label { margin-top: 16px; }
      .f-9x16 .l-poster .title, .f-9x16 .l-poster .title.long { font-size: 60px; }
      .f-9x16 .l-poster .rows { position: static; width: auto; margin-top: 28px; }
      .f-9x16 .l-poster .row { padding: 10px 0; }
      .f-9x16 .l-poster .row .v { font-size: 26px; }
      /* statement: the title is the scene */
      .l-statement .left { text-align: center; }
      .f-16x9 .l-statement .left { left: 220px; top: 200px; width: 1480px; }
      .f-9x16 .l-statement .left { left: 80px; top: 330px; width: 860px; }
      .l-statement .num { font-size: 96px; }
      .f-9x16 .l-statement .num { font-size: 84px; }
      .l-statement .title, .l-statement .title.long { margin-top: 20px; font-size: 118px; font-style: italic; font-weight: 400; line-height: 1.04; }
      .f-9x16 .l-statement .title, .f-9x16 .l-statement .title.long { font-size: 84px; }
      .f-16x9 .l-statement .rows { display: flex; justify-content: center; gap: 48px; margin-top: 56px; border-bottom: 0; }
      .f-16x9 .l-statement .row { display: block; width: 360px; text-align: left; }
      .f-16x9 .l-statement .row .v { display: block; margin-top: 8px; }
      .f-9x16 .l-statement .rows { position: static; width: auto; margin-top: 44px; }
      .f-9x16 .l-statement .row { padding: 12px 0; }
      .f-9x16 .l-statement .row .v { font-size: 28px; }
`;
