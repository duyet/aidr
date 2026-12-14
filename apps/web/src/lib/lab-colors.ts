/**
 * One fixed colour per lab for charts, so a lab keeps its colour on every
 * chart and in every filter (dataviz: colour follows the entity). Keyed by
 * `labId`. A lab with no entry is neutral gray; there is never a generated
 * hue. Dark values are the same hue stepped for a dark surface.
 */
export interface LabColor {
  light: string;
  dark: string;
}

const NEUTRAL: LabColor = { light: "#8a8a8a", dark: "#9a9a9a" };

const LAB_COLORS: Readonly<Record<string, LabColor>> = {
  openai: { light: "#1d1d1f", dark: "#ececec" },
  anthropic: { light: "#cf6a45", dark: "#e08a6d" },
  google: { light: "#1e8e3e", dark: "#3cb35a" },
  meta: { light: "#7a4de0", dark: "#9b7cf0" },
  xai: { light: "#6a6a70", dark: "#a2a2a8" },
  deepseek: { light: "#4a54d6", dark: "#7078ea" },
  qwen: { light: "#a64fd1", dark: "#c07ae6" },
  mistral: { light: "#e8870e", dark: "#f0a03a" },
  moonshotai: { light: "#2563eb", dark: "#5a8cf2" },
  zai: { light: "#0ea5d9", dark: "#38bdf0" },
  minimax: { light: "#d6336c", dark: "#ea6a96" },
  bytedance: { light: "#0d9488", dark: "#2dbdb0" },
};

export function labColor(lab: string): LabColor {
  return LAB_COLORS[lab] ?? NEUTRAL;
}

/** Colours of the labs a chart shows, for clients that draw their own. */
export function labColors(labs: Iterable<string>): Record<string, LabColor> {
  return Object.fromEntries([...new Set(labs)].map((l) => [l, labColor(l)]));
}
