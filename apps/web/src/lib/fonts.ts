export const FONT_PRELOAD_DECISION =
  "no font preload: under font-display: optional it costs 316 ms of LCP element render delay (1,016 -> 1,332 ms, median of 3, cold mobile) and cannot land inside the ~100 ms block period" as const;

export const NON_CRITICAL_FONT_SUBSETS = ["newsreader-wght"] as const;

export const SANS_FALLBACK_WIDTH_RATIO = { min: 1.058, max: 1.081 } as const;
