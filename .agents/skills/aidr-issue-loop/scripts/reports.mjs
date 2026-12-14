// Reader reports (reader_reports) into issues. Pure planning; issue-loop.mjs
// reads the admin API and writes. The Worker escalates a group (a hide, or any
// report on a rewritten short); the loop only files it. Issues carry ids,
// counts and enum reasons, never a reporter's note: the repo is public.

export const REPORT_LABELS = ["source:reader", "area:content"];
export const REPORT_TICKET_LABELS = [...REPORT_LABELS, "needs-owner"];

const ID_CHARS = 8;
const GROUP_LIMIT = 200;
const SUMMARY_TARGETS = ["summary", "translation"];

/** A Date -> "2026-W51" (ISO 8601 week, UTC). */
export function isoWeek(date) {
  const day = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/**
 * One ticket per story and target. Groups that differ only in language or
 * length join one ticket, because the key is one token (the issue dedupe
 * reads `[word token]`). A group with no story (general feedback) has no
 * per-report ticket: it only counts in the weekly issue.
 */
export function reportTickets(groups) {
  const byKey = new Map();
  for (const group of groups) {
    if (!group.item_id) continue;
    const key = `reader-report ${String(group.item_id).slice(0, ID_CHARS)}/${group.target}`;
    if (!byKey.has(key)) byKey.set(key, { key, groups: [] });
    byKey.get(key).groups.push(group);
  }
  return [...byKey.values()].map(({ key, groups: rows }) => {
    const first = rows[0];
    const ids = rows.flatMap((row) => row.ids);
    const reasons = [...new Set(rows.flatMap((row) => row.reasons))];
    const lines = rows.map(
      (row) =>
        `- ${row.lang ?? "any language"}, ${row.length ?? "no length"}: ${row.reporters} reporters, ${row.reports} reports, reasons ${row.reasons.join(", ")}`
    );
    return {
      key,
      ids,
      title:
        `[${key}] ${first.target} report escalated: ${first.title ?? first.item_id}`.slice(
          0,
          240
        ),
      labels: REPORT_TICKET_LABELS,
      dedupe: "all",
      body: [
        `**Story:** ${first.item_id}${first.url ? ` (${first.url})` : ""}`,
        `**Target:** ${first.target}`,
        "",
        "## Escalated groups",
        "",
        ...lines,
        "",
        `Reasons: ${reasons.join(", ")}. Reporter notes stay in the admin view (\`GET /api/admin/reports?status=escalated\`); they are not copied here.`,
        "",
        "The Worker escalated this group after a hide or a report on a rewritten summary. Decide: fix the text, regenerate it, or dismiss the reports (`POST /api/admin/reports/decide`).",
      ].join("\n"),
    };
  });
}

const count = (rows, pick) => {
  const out = new Map();
  for (const row of rows) {
    const key = pick(row);
    out.set(key, (out.get(key) ?? 0) + row.reports);
  }
  return [...out].sort(([a], [b]) => String(a).localeCompare(String(b)));
};

const table = (heading, rows, pick) => {
  const lines = count(rows, pick).map(([name, n]) => `| ${name} | ${n} |`);
  return lines.length
    ? [`### ${heading}`, "", "| | reports |", "| --- | --- |", ...lines, ""]
    : [];
};

const truncatedNote = (groups) =>
  groups.length >= GROUP_LIMIT
    ? [
        `The admin list is capped at ${GROUP_LIMIT} groups, so these counts may be low.`,
        "",
      ]
    : [];

/** Weekly feedback issue: counts by target and status, no text. */
export function feedbackTicket(groups, week) {
  const key = `reader-feedback ${week}`;
  return {
    key,
    title: `[${key}] Reader reports of the last 7 days`,
    labels: REPORT_TICKET_LABELS,
    dedupe: "all",
    body: [
      `Reader reports of the 7 days before this issue was filed (${week}). Counts only, no text.`,
      "",
      ...table("By target", groups, (row) => row.target),
      ...table("By status", groups, (row) => row.status),
      ...table(
        "Feedback by kind",
        groups.filter((row) => row.target === "feedback"),
        (row) => row.reasons.join(", ")
      ),
      ...truncatedNote(groups),
      "Read the notes in the admin view only.",
    ].join("\n"),
  };
}

/** Weekly summary report: reports on summaries and translations, by length. */
export function summaryTicket(groups, week) {
  const key = `summary-report ${week}`;
  const rows = groups.filter((row) => SUMMARY_TARGETS.includes(row.target));
  return {
    key,
    title: `[${key}] Summary and translation reports of the last 7 days`,
    labels: REPORT_TICKET_LABELS,
    dedupe: "all",
    body: [
      `Reports on summaries and translations of the 7 days before this issue was filed (${week}). Counts only.`,
      "",
      ...table(
        "By language and length",
        rows,
        (row) => `${row.lang ?? "-"} ${row.length ?? "-"}`
      ),
      ...table(
        "By reason",
        rows.flatMap((row) =>
          row.reasons.map((reason) => ({ reports: row.reports, reason }))
        ),
        (row) => row.reason
      ),
      ...table("By status", rows, (row) => row.status),
      ...truncatedNote(groups),
      "The owner reads this before changing the default length (owner decision 8).",
    ].join("\n"),
  };
}
