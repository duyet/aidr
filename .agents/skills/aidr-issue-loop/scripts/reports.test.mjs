import assert from "node:assert/strict";
import test from "node:test";
import {
  fileReaderReports,
  fingerprint,
  indexIssues,
  labelsFor,
} from "./issue-loop.mjs";
import {
  feedbackTicket,
  isoWeek,
  REPORT_TICKET_LABELS,
  reportTickets,
  summaryTicket,
} from "./reports.mjs";

const ITEM = "ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12cd34ef56ab12";

const group = (extra = {}) => ({
  item_id: ITEM,
  target: "summary",
  lang: "en",
  length: "short",
  status: "escalated",
  reporters: 2,
  reports: 3,
  reasons: ["wrong_fact"],
  ids: [11, 12, 13],
  title: "A story",
  url: "https://example.com/a",
  notes: ["my private note text"],
  ...extra,
});

test("isoWeek follows ISO 8601 across a year boundary", () => {
  assert.equal(isoWeek(new Date("2026-12-14T10:00:00Z")), "2026-W51");
  assert.equal(isoWeek(new Date("2027-01-01T00:00:00Z")), "2026-W53");
  assert.equal(isoWeek(new Date("2027-01-04T00:00:00Z")), "2027-W01");
});

test("an escalated group becomes one needs-owner ticket whose key dedupes", () => {
  const [ticket] = reportTickets([
    group(),
    group({ lang: "vi", ids: [21], reports: 1, reporters: 1 }),
  ]);
  assert.equal(
    ticket.title.startsWith("[reader-report ab12cd34/summary] "),
    true
  );
  assert.equal(fingerprint(ticket.title), "reader-report ab12cd34/summary");
  assert.deepEqual(ticket.ids, [11, 12, 13, 21]);
  assert.deepEqual(ticket.labels, REPORT_TICKET_LABELS);
  assert.ok(ticket.labels.includes("needs-owner"));
  assert.ok(ticket.labels.includes("source:reader"));
  assert.ok(ticket.labels.includes("area:content"));
});

test("no ticket text carries a reporter's note", () => {
  const escalated = [group()];
  const texts = [
    reportTickets(escalated)[0].body,
    feedbackTicket(escalated, "2026-W51").body,
    summaryTicket(escalated, "2026-W51").body,
  ];
  for (const text of texts) assert.equal(text.includes("private note"), false);
});

test("a group with no story is not filed per report", () => {
  assert.deepEqual(
    reportTickets([group({ item_id: null, target: "feedback" })]),
    []
  );
});

test("weekly issues carry counts and one key per ISO week", () => {
  const groups = [
    group({ status: "new", reports: 4 }),
    group({ target: "feedback", item_id: null, reasons: ["bug"], reports: 2 }),
  ];
  const feedback = feedbackTicket(groups, "2026-W51");
  assert.equal(fingerprint(feedback.title), "reader-feedback 2026-W51");
  assert.match(feedback.body, /\| summary \| 4 \|/);
  assert.match(feedback.body, /\| bug \| 2 \|/);
  const summary = summaryTicket(groups, "2026-W51");
  assert.equal(fingerprint(summary.title), "summary-report 2026-W51");
  assert.match(summary.body, /\| en short \| 4 \|/);
  assert.equal(summary.body.includes("bug"), false);
});

test("intake labels for reader keys leave needs-owner to the creator", () => {
  assert.deepEqual(labelsFor("reader-report ab12cd34/summary"), [
    "source:reader",
    "area:content",
  ]);
});

function harness(existing = []) {
  const created = [];
  const decided = [];
  const w = {
    create: (item) => {
      created.push(item.title);
      return `https://github.com/duyet/aidr/issues/${900 + created.length}\n`;
    },
  };
  const run = (input) =>
    fileReaderReports({
      escalated: [group()],
      week: [group()],
      now: new Date("2026-12-14T10:00:00Z"),
      index: indexIssues(existing),
      w,
      log: () => {},
      decide: async (ids, issue) => {
        decided.push({ ids, issue });
      },
      ...input,
    });
  return { created, decided, run };
}

test("a new escalated group is filed, then marked filed with the issue number", async () => {
  const { created, decided, run } = harness();
  const { filed } = await run();
  assert.equal(filed, 1);
  assert.equal(created.length, 3);
  assert.ok(
    created.some((t) => t.startsWith("[reader-report ab12cd34/summary]"))
  );
  assert.deepEqual(decided, [{ ids: [11, 12, 13], issue: 903 }]);
});

test("a rerun files nothing twice but still marks an unmarked group", async () => {
  const { created, decided, run } = harness([
    {
      number: 41,
      title: "[reader-report ab12cd34/summary] x",
      state: "CLOSED",
      labels: [],
    },
    {
      number: 42,
      title: "[reader-feedback 2026-W51] x",
      state: "OPEN",
      labels: [],
    },
    {
      number: 43,
      title: "[summary-report 2026-W51] x",
      state: "OPEN",
      labels: [],
    },
  ]);
  await run();
  assert.deepEqual(created, []);
  assert.deepEqual(decided, [{ ids: [11, 12, 13], issue: 41 }]);
});

test("a quiet week files no weekly issue", async () => {
  const { created, run } = harness();
  await run({ escalated: [], week: [] });
  assert.deepEqual(created, []);
});

test("a dry run creates nothing it can number, so nothing is marked", async () => {
  const { decided, run } = harness();
  await run({ w: { create: () => "" } });
  assert.deepEqual(decided, []);
});
