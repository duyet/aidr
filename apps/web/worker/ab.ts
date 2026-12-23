import {
  AB_TESTS,
  type AbEvent,
  type AbTest,
  type AbVariant,
} from "../src/lib/ab.js";
import { isBotUserAgent } from "./reads.js";

export interface AbBeacon {
  test: AbTest;
  variant: AbVariant;
  event: AbEvent;
}

export function parseAbBeacon(body: string): AbBeacon | null {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const { test, variant, event } = raw as Record<string, unknown>;
  if (typeof test !== "string" || !Object.hasOwn(AB_TESTS, test)) return null;
  if (variant !== "a" && variant !== "b") return null;
  if (event !== "seen" && event !== "goal") return null;
  return { test: test as AbTest, variant, event };
}

/** Counts people only: known bots, scripts and other sites add nothing. */
export async function decideAb(input: {
  ua: string | null;
  fetchSite: string | null;
  ip: string | null;
  limiter: RateLimit | undefined;
  body: string;
  db: D1Database;
  day: string;
}): Promise<204 | 400> {
  if (isBotUserAgent(input.ua) || input.fetchSite !== "same-origin") return 204;
  const beacon = parseAbBeacon(input.body);
  if (!beacon) return 400;
  const { test, variant, event } = beacon;
  if (input.limiter) {
    if (!input.ip) return 204;
    // The key has no version in it, so one address can't fill both sides.
    const { success } = await input.limiter.limit({
      key: `${input.ip}|ab|${test}|${event}`,
    });
    if (!success) return 204;
  }
  await input.db
    .prepare(
      `INSERT INTO ab_counts (test, variant, day, event, count)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(test, variant, day, event) DO UPDATE SET count = count + 1`
    )
    .bind(test, variant, input.day, event)
    .run();
  return 204;
}
