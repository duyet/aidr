/*
 * Reader view constants shared by the web app and the Chrome extension.
 * Plain ES module with no imports: the extension has no bundler and loads a
 * byte-identical copy at apps/extension/js/shared/reader-view.js
 * (`pnpm --filter @aidr/libs sync-extension`; reader-view.test.mjs fails on
 * drift). Types live in reader-view.d.ts.
 */

export const DEFAULT_THEME = "light";

export const TLDR_VIEWS = ["image", "rows2", "rows3"];

export const DEFAULT_TLDR_VIEW = "rows2";

export function normalizeTldrView(value) {
  if (TLDR_VIEWS.includes(value)) return value;
  return DEFAULT_TLDR_VIEW;
}

export function tldrRows(view) {
  return view === "rows3" ? 3 : 2;
}

export const TLDR_VIEW_ICONS = {
  image: [
    ["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2", ry: "2" }],
    ["circle", { cx: "9", cy: "9", r: "2" }],
    ["path", { d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" }],
  ],
  rows2: [
    ["path", { d: "M5 9h14" }],
    ["path", { d: "M5 15h14" }],
  ],
  rows3: [
    ["path", { d: "M4 5h16" }],
    ["path", { d: "M4 12h16" }],
    ["path", { d: "M4 19h16" }],
  ],
};
