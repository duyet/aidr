// The look ledger: what each rendered day wore, read from the day's timeline.json receipt (build.mjs writes theme,
// layouts and sound there), so repeats can be reviewed and avoided. Read-only: the build never reads it back.
// node scripts/looks-ledger.mjs           the table and every repeat
// node scripts/looks-ledger.mjs --check   the same, exit 1 when a day repeats the one before it
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const EDITIONS = resolve(import.meta.dirname, "../editions");

/** One day of the ledger from its timeline.json: the look axes, layout per story rank, and the scene types used. */
export function ledgerEntry(timeline) {
  const { date, theme = {}, layouts = {}, sound } = timeline;
  return {
    date,
    look: theme,
    layouts,
    scenes: [...new Set(Object.values(layouts))].sort(),
    ...(sound ? { sound } : {}),
  };
}

/** Every edition under `dir` that has a timeline.json, oldest first. */
export function readLedger(dir = EDITIONS) {
  return readdirSync(dir)
    .sort()
    .filter((d) => existsSync(join(dir, d, "timeline.json")))
    .map((d) =>
      ledgerEntry(
        JSON.parse(readFileSync(join(dir, d, "timeline.json"), "utf8"))
      )
    );
}

const sequence = (e) => Object.values(e.layouts).join(">");

/**
 * What each day shares with the day before it: an axis id, the transition and background pair, or the whole
 * scene sequence. A day that shares nothing has no row. Days are compared in ledger order, so a gap in the
 * ledger compares across it.
 */
export function repeats(ledger) {
  const out = [];
  for (let i = 1; i < ledger.length; i++) {
    const [prev, day] = [ledger[i - 1], ledger[i]];
    const same = Object.keys(day.look).filter(
      (axis) => axis !== "accent" && day.look[axis] === prev.look[axis]
    );
    if (
      day.look.transition !== undefined &&
      day.look.transition === prev.look.transition &&
      day.look.background === prev.look.background
    )
      same.push("transition+background");
    if (sequence(day) && sequence(day) === sequence(prev)) same.push("layouts");
    if (same.length) out.push({ date: day.date, prev: prev.date, same });
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const ledger = readLedger();
  for (const e of ledger)
    console.log(
      e.date,
      Object.values(e.look).join("/") || "-",
      e.scenes.join(",") || "-"
    );
  const rep = repeats(ledger);
  for (const r of rep)
    console.log(`! ${r.date} repeats ${r.prev}: ${r.same.join(", ")}`);
  if (rep.length && process.argv.includes("--check")) process.exit(1);
}
