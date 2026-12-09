/**
 * The reader themes. A theme is a CSS override under
 * `html[data-skin="…"]` (packages/ui/themes/), so AI;DR is the *absence* of
 * the attribute: a page with no data-skin paints exactly what shipped before
 * the theme system.
 *
 * The choice is stored in the bare localStorage key below, not inside
 * `news_prefs`: the head boot script has to read it before first paint and
 * must not parse JSON to do it.
 */

export const THEME_IDS = ["aidr", "newspaper"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = "aidr";

/** Bare string key shared by the web head script and (phase 4) the extension. */
export const THEME_STORAGE_KEY = "aidr_skin";

export interface ThemeMeta {
  id: ThemeId;
  label: { en: string; vi: string };
  /** Picker strip colors: [background, foreground, accent]. */
  preview: { light: [string, string, string]; dark: [string, string, string] };
}

export const THEMES: Record<ThemeId, ThemeMeta> = {
  aidr: {
    id: "aidr",
    label: { en: "AI;DR", vi: "AI;DR" },
    preview: {
      light: ["#ffffff", "#1f1e1d", "#8f4300"],
      dark: ["#1f1e1d", "#f5f4ee", "#f5c518"],
    },
  },
  newspaper: {
    id: "newspaper",
    label: { en: "Newspaper", vi: "Báo giấy" },
    preview: {
      light: ["#f4efe4", "#141210", "#8b1a1a"],
      dark: ["#16140f", "#ebe5d6", "#e07a5f"],
    },
  },
};

/** Anything unknown (missing, empty, garbage, an old id) is the default. */
export function parseThemeId(value: unknown): ThemeId {
  return typeof value === "string" &&
    (THEME_IDS as readonly string[]).includes(value)
    ? (value as ThemeId)
    : DEFAULT_THEME;
}
