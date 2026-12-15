#!/usr/bin/env tsx
/**
 * Dispatch the content review. Does not call the model.
 *
 *   pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --date 2026-12-15
 *   pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --days 3
 *   pnpm --filter @aidr/web exec tsx scripts/review-kick.ts --date 2026-12-01 --days 2
 *
 * One `gh workflow run "Claude review" --ref master` with inputs date (the
 * last day) and days (1 to 14). mode is propose unless --apply is set.
 */
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { AUDIENCE_TIMEZONE, localCalendarDate } from "../worker/time";

const DAY_MIN = 1;
const DAY_MAX = 14;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_ERROR = "days must be an integer from 1 to 14";
const DATE_ERROR = "date must be YYYY-MM-DD";

export interface KickPlan {
  date: string;
  days: number;
  mode: "propose" | "apply";
  dates: string[];
}

export function assertCalendarDate(value: string): string {
  const match = DAY_RE.exec(value);
  if (!match) throw new Error(DATE_ERROR);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    throw new Error(DATE_ERROR);
  }
  return value;
}

export function parseDayCount(value: string): number {
  if (!/^\d+$/.test(value)) throw new Error(DAYS_ERROR);
  const days = Number(value);
  if (!Number.isInteger(days) || days < DAY_MIN || days > DAY_MAX) {
    throw new Error(DAYS_ERROR);
  }
  return days;
}

function shiftCalendarDate(iso: string, deltaDays: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + deltaDays);
  return utc.toISOString().slice(0, 10);
}

/** Inclusive calendar days ending on `end`, oldest first. */
export function reviewDates(end: string, days: number): string[] {
  const last = assertCalendarDate(end);
  if (!Number.isInteger(days) || days < DAY_MIN || days > DAY_MAX) {
    throw new Error(DAYS_ERROR);
  }
  const dates: string[] = [];
  for (let back = days - 1; back >= 0; back--) {
    dates.push(shiftCalendarDate(last, -back));
  }
  return dates;
}

export function planKick(argv: readonly string[], today: string): KickPlan {
  let date: string | undefined;
  let daysRaw: string | undefined;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") {
      apply = true;
      continue;
    }
    if (arg === "--date" || arg === "--days") {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(arg === "--date" ? DATE_ERROR : DAYS_ERROR);
      }
      i++;
      if (arg === "--date") date = value;
      else daysRaw = value;
      continue;
    }
    throw new Error(`unknown argument ${arg}`);
  }
  if (date === undefined && daysRaw === undefined) {
    throw new Error("pass --date or --days");
  }
  const days = daysRaw === undefined ? 1 : parseDayCount(daysRaw);
  const end =
    date === undefined ? assertCalendarDate(today) : assertCalendarDate(date);
  return {
    date: end,
    days,
    mode: apply ? "apply" : "propose",
    dates: reviewDates(end, days),
  };
}

export function kickGhArgs(plan: KickPlan): string[] {
  return [
    "workflow",
    "run",
    "Claude review",
    "--ref",
    "master",
    "-f",
    `date=${plan.date}`,
    "-f",
    `days=${plan.days}`,
    "-f",
    `mode=${plan.mode}`,
  ];
}

export function formatKickCommand(plan: KickPlan): string {
  const args = kickGhArgs(plan).map((arg) =>
    arg.includes(" ") ? `"${arg}"` : arg
  );
  return ["gh", ...args].join(" ");
}

function main(): number {
  let plan: KickPlan;
  try {
    plan = planKick(
      process.argv.slice(2),
      localCalendarDate(Date.now(), AUDIENCE_TIMEZONE)
    );
  } catch (error) {
    console.error(
      `review-kick: ${error instanceof Error ? error.message : "failed"}`
    );
    return 1;
  }
  const args = kickGhArgs(plan);
  console.log(formatKickCommand(plan));
  const run = spawnSync("gh", args, { encoding: "utf8" });
  if (run.error) {
    console.error(run.error.message);
    return 1;
  }
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  const url = output.match(/https:\/\/\S+/)?.[0];
  if (url) console.log(url);
  if ((run.status ?? 1) !== 0) {
    const rest = output.replace(url ?? "", "").trim();
    if (rest) console.error(rest);
    return run.status ?? 1;
  }
  return 0;
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  process.exitCode = main();
}
