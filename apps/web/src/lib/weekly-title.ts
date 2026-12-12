import type { Lang } from "./types";

export function weeklyTitle(lang: Lang): string {
  return lang === "vi" ? "AI;DR Tuần Này" : "AI;DR Weekly";
}
