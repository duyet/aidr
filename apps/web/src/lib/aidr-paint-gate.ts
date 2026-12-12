export const AIDR_END_ID = "aidr-end";

export const AIDR_PAINT_GATE_LINK = {
  rel: "expect",
  href: `#${AIDR_END_ID}`,
  blocking: "render",
} as const;
