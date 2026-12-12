export const THEME_IDS = ["aidr", "newspaper"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME: ThemeId = "aidr";

export const THEME_STORAGE_KEY = "aidr_skin";

export interface ThemeMeta {
  id: ThemeId;
  label: { en: string; vi: string };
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

export function parseThemeId(value: unknown): ThemeId {
  return typeof value === "string" &&
    (THEME_IDS as readonly string[]).includes(value)
    ? (value as ThemeId)
    : DEFAULT_THEME;
}
