import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDays,
  jsonPathArg,
  parseTsv,
  sumByDay,
} from "./asc-analytics.mjs";

const tsv = [
  "Date\tEvent\tCounts",
  "2026-12-05\tInstall\t4",
  "2026-12-05\tInstall\t3",
  "2026-12-05\tDelete\t1",
  "2026-12-06\tInstall\t2",
].join("\n");

test("a day's installs add up across territories and deletions stay apart", () => {
  const out = sumByDay(parseTsv(tsv), "Counts");
  assert.deepEqual(out["2026-12-05"], { Install: 7, Delete: 1 });
  assert.deepEqual(out["2026-12-06"], { Install: 2 });
});

test("rows without a date are ignored, not counted as a day", () => {
  assert.deepEqual(sumByDay([{ Counts: "9" }], "Counts"), {});
});

test("buildDays gives one row per day, oldest first, from both reports", () => {
  const sessions = parseTsv(
    [
      "Date\tSessions\tUnique Devices",
      "2026-12-06\t30\t8",
      "2026-12-06\t5\t2",
      "2026-12-05\t10\t4",
    ].join("\n")
  );
  assert.deepEqual(
    buildDays({ installRows: parseTsv(tsv), sessionRows: sessions }),
    [
      {
        day: "2026-12-05",
        installs: 7,
        deletions: 1,
        sessions: 10,
        devices: 4,
      },
      {
        day: "2026-12-06",
        installs: 2,
        deletions: 0,
        sessions: 35,
        devices: 10,
      },
    ]
  );
});

test("a report Apple has not prepared leaves its numbers out instead of zero", () => {
  // Zero would read as "nobody opened the app"; absent reads as "unknown yet".
  assert.deepEqual(buildDays({ installRows: parseTsv(tsv) })[0], {
    day: "2026-12-05",
    installs: 7,
    deletions: 1,
  });
  assert.deepEqual(buildDays({}), []);
});

test("sessions rows without a Sessions column do not become zero sessions", () => {
  const rows = parseTsv("Date\tUnique Devices\n2026-12-05\t4");
  assert.deepEqual(buildDays({ sessionRows: rows }), [
    { day: "2026-12-05", devices: 4 },
  ]);
});

test("--json needs a path", () => {
  assert.equal(jsonPathArg(["--start"]), null);
  assert.equal(jsonPathArg(["--json", "out.json"]), "out.json");
  assert.throws(() => jsonPathArg(["--json"]));
  assert.throws(() => jsonPathArg(["--json", "--start"]));
});
