import type { Lang } from "./types";

/** The weekly paper's name. Kept apart from WeeklyPaper.tsx so route heads
 * that only need the name do not pull the paper into every page's bundle. */
export function weeklyTitle(lang: Lang): string {
  return lang === "vi" ? "AI;DR Tuần Này" : "AI;DR Weekly";
}
