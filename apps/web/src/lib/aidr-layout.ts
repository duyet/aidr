const AIDR_LAYOUTS = ["a", "b", "c"] as const;
export type AidrLayout = (typeof AIDR_LAYOUTS)[number];

export const DEFAULT_AIDR_LAYOUT: AidrLayout = "a";

export function parseAidrLayout(raw: unknown): AidrLayout {
  if (raw === "b" || raw === "c" || raw === "a") return raw;
  return DEFAULT_AIDR_LAYOUT;
}
