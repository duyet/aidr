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

/** A lesson the review marked for the skill and REVIEW.md, without the DOC: mark. */
export function docRules(lessons: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const lesson of lessons) {
    const match = /^DOC:\s*(.+)$/i.exec(lesson.trim());
    const rule = match?.[1]?.trim() ?? "";
    const key = rule.toLowerCase();
    if (!rule || seen.has(key)) continue;
    seen.add(key);
    out.push(rule);
  }
  return out;
}

export const STANDING_RULES_HEADING = "## Standing rules from reviews";

function ruleText(line: string): string {
  return line
    .replace(/^[-*]\s+/, "")
    .replace(/^DOC:\s*/i, "")
    .trim()
    .toLowerCase();
}

/** Appends rules that are not already a bullet. Leaves the file alone when nothing is new. */
export function withStandingRules(
  markdown: string,
  rules: readonly string[]
): string {
  const missing = rules.filter(
    (rule) =>
      !markdown
        .split(/\r?\n/)
        .some((line) => ruleText(line) === rule.trim().toLowerCase())
  );
  if (missing.length === 0) return markdown;
  const bullets = missing.map((rule) => `- ${rule}`).join("\n");
  const trimmed = markdown.replace(/\s*$/, "");
  if (trimmed.includes(STANDING_RULES_HEADING)) {
    return `${trimmed}\n${bullets}\n`;
  }
  return `${trimmed}\n\n${STANDING_RULES_HEADING}\n\n${bullets}\n`;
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
