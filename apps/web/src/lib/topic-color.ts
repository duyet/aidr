export interface TopicColor {
  light: string;
  dark: string;
}

export const TOPIC_COLOR_PALETTE: readonly TopicColor[] = [
  { light: "#b91c1c", dark: "#f87171" }, // red
  { light: "#c2410c", dark: "#fb923c" }, // orange
  { light: "#92400e", dark: "#fbbf24" }, // amber
  { light: "#15803d", dark: "#4ade80" }, // green
  { light: "#0f766e", dark: "#2dd4bf" }, // teal
  { light: "#0e7490", dark: "#22d3ee" }, // cyan
  { light: "#1d4ed8", dark: "#60a5fa" }, // blue
  { light: "#4338ca", dark: "#818cf8" }, // indigo
  { light: "#6d28d9", dark: "#a78bfa" }, // violet
  { light: "#7e22ce", dark: "#c084fc" }, // purple
  { light: "#be185d", dark: "#f472b6" }, // pink
  { light: "#be123c", dark: "#fb7185" }, // rose
] as const;

export const CATEGORY_NAMES = [
  "Models",
  "Regulation",
  "Products",
  "Agents",
  "Research",
  "Industry",
  "Legal",
  "Infra",
  "Releases",
  "Chips",
  "Funding",
  "Tools",
  "Frameworks",
  "Data",
  "Open Source",
] as const;

const CATEGORY_COLOR_BY_NAME = new Map<string, TopicColor>([
  ["models", TOPIC_COLOR_PALETTE[6]], // blue
  ["regulation", TOPIC_COLOR_PALETTE[0]], // red
  ["products", TOPIC_COLOR_PALETTE[5]], // cyan
  ["agents", TOPIC_COLOR_PALETTE[7]], // indigo
  ["research", TOPIC_COLOR_PALETTE[8]], // violet
  ["industry", TOPIC_COLOR_PALETTE[1]], // orange
  ["legal", TOPIC_COLOR_PALETTE[11]], // rose
  ["infra", TOPIC_COLOR_PALETTE[4]], // teal
  ["releases", TOPIC_COLOR_PALETTE[3]], // green
  ["chips", TOPIC_COLOR_PALETTE[2]], // amber
  ["funding", TOPIC_COLOR_PALETTE[9]], // purple
  ["tools", TOPIC_COLOR_PALETTE[10]], // pink
  ["frameworks", TOPIC_COLOR_PALETTE[2]], // amber, shared with chips
  ["data", TOPIC_COLOR_PALETTE[5]], // cyan, shared with products
  ["open source", TOPIC_COLOR_PALETTE[3]], // green, shared with releases
]);

export const NEUTRAL_CATEGORY_COLOR: TopicColor = {
  light: "#474747",
  dark: "#a3a3a3",
};

export function isKnownCategory(category: string | null | undefined): boolean {
  const canonical = category?.trim().toLowerCase();
  return Boolean(canonical && CATEGORY_COLOR_BY_NAME.has(canonical));
}

function hashString(input: string): number {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 33 + input.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}

export function topicColor(tag: string): TopicColor {
  const canonical = tag.trim().toLowerCase();
  const index = hashString(canonical) % TOPIC_COLOR_PALETTE.length;
  return TOPIC_COLOR_PALETTE[index];
}

// Colors for the "What do you follow?" picker. An interest that maps to a
// category reuses that category's color; the rest take a palette hue here.
const INTEREST_COLOR_BY_ID = new Map<string, TopicColor>([
  ["papers", categoryColor("research")],
  ["models", categoryColor("models")],
  ["agents", categoryColor("agents")],
  ["products", categoryColor("products")],
  ["openSource", categoryColor("open source")],
  ["chips", categoryColor("chips")],
  ["business", categoryColor("industry")],
  ["policy", categoryColor("regulation")],
  ["engineering", TOPIC_COLOR_PALETTE[4]], // teal
  ["finance", TOPIC_COLOR_PALETTE[3]], // green
  ["news", TOPIC_COLOR_PALETTE[10]], // pink
  ["marketing", TOPIC_COLOR_PALETTE[2]], // amber
  ["safety", TOPIC_COLOR_PALETTE[11]], // rose
  ["security", TOPIC_COLOR_PALETTE[7]], // indigo
  ["geopolitics", TOPIC_COLOR_PALETTE[9]], // purple
  ["energy", TOPIC_COLOR_PALETTE[1]], // orange
  ["science", TOPIC_COLOR_PALETTE[5]], // cyan
]);

export function interestColor(id: string): TopicColor {
  return INTEREST_COLOR_BY_ID.get(id) ?? NEUTRAL_CATEGORY_COLOR;
}

export function categoryColor(category: string | null | undefined): TopicColor {
  const canonical = category?.trim().toLowerCase();
  return (
    (canonical ? CATEGORY_COLOR_BY_NAME.get(canonical) : undefined) ??
    NEUTRAL_CATEGORY_COLOR
  );
}
