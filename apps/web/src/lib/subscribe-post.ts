import { abGoal } from "./ab";
import type { EventParams } from "./analytics/events";
import { track } from "./analytics/track";

export type SubscribeSource = EventParams<"subscribe_submit">["source"];

export const FALLBACK_TIMEZONE = "Asia/Ho_Chi_Minh";

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return FALLBACK_TIMEZONE;
  }
}

function errorReason(status: number): EventParams<"subscribe_error">["reason"] {
  if (status === 400) return "invalid";
  if (status === 429) return "rate_limited";
  return "server";
}

export async function postSubscribe(
  source: SubscribeSource,
  fields: { email: string; lang: string } & Record<string, unknown>
): Promise<boolean> {
  track("subscribe_submit", { source });
  try {
    const res = await fetch("/api/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ timezone: browserTimezone(), ...fields, source }),
    });
    if (res.ok) {
      track("subscribe_success", { source });
      abGoal("signup");
      return true;
    }
    track("subscribe_error", { source, reason: errorReason(res.status) });
  } catch {
    track("subscribe_error", { source, reason: "network" });
  }
  return false;
}
