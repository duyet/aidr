/**
 * Lessons the review agent wrote at the end of earlier reports. The next
 * GitHub Actions run reads them back from agent_runs and puts them in the
 * prompt. A lesson is not a site change. Standing rules that should stay
 * live in the aidr-edition-review skill and REVIEW.md.
 */

export const LESSON_LIMIT = 24;

export function lessonsFromReport(report: string | null | undefined): string[] {
  if (!report) return [];
  const lines = report.split(/\r?\n/);
  const start = lines.findIndex((line) => /^lessons:?\s*$/i.test(line.trim()));
  if (start < 0) return [];
  const out: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (out.length) break;
      continue;
    }
    if (!trimmed.startsWith("-") && !trimmed.startsWith("*")) break;
    const text = trimmed.replace(/^[-*]\s+/, "").trim();
    if (text) out.push(text);
  }
  return out;
}

/** Newest reports first. The first time a lesson appears wins. */
export function standingLessons(
  reports: readonly (string | null | undefined)[]
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const report of reports) {
    for (const lesson of lessonsFromReport(report)) {
      const key = lesson.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(lesson);
      if (out.length >= LESSON_LIMIT) return out;
    }
  }
  return out;
}
