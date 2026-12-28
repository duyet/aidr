import {
  AB_TESTS,
  type AbEvent,
  type AbVariant,
  type AnyAbTest,
  IOS_AB_TESTS,
} from "../src/lib/ab.js";
import type { ClientBucket } from "../src/lib/usage.js";
import { isBotUserAgent } from "./reads.js";

export interface AbBeacon {
  test: AnyAbTest;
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
  if (typeof test !== "string") return null;
  if (!Object.hasOwn(AB_TESTS, test) && !Object.hasOwn(IOS_AB_TESTS, test)) {
    return null;
  }
  if (variant !== "a" && variant !== "b") return null;
  if (event !== "seen" && event !== "goal") return null;
  return { test: test as AnyAbTest, variant, event };
}

/**
 * Counts people only: known bots, scripts and other sites add nothing. The
 * website counts its own tests, a release build of the iPhone app counts the
 * app's, and neither can add to the other's.
 */
export async function decideAb(input: {
  ua: string | null;
  fetchSite: string | null;
  client: ClientBucket;
  ip: string | null;
  limiter: RateLimit | undefined;
  body: string;
  db: D1Database;
  day: string;
}): Promise<204 | 400> {
  const ios = input.client === "ios-app";
  if (isBotUserAgent(input.ua)) return 204;
  if (!ios && input.fetchSite !== "same-origin") return 204;
  const beacon = parseAbBeacon(input.body);
  if (!beacon) return 400;
  const { test, variant, event } = beacon;
  if (Object.hasOwn(IOS_AB_TESTS, test) !== ios) return 204;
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
