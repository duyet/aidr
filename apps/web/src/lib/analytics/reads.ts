import type { ReadChannel, ReadKind } from "../../../worker/reads";
import { abGoal } from "../ab";
import { landingChannel, readCampaign } from "./landing";

export function readChannelFor(search: string): ReadChannel {
  return landingChannel(readCampaign(search)) ?? "web";
}

export function recordRead(itemId: string, kind: ReadKind): void {
  abGoal("story");
  try {
    const day = new Date().toISOString().slice(0, 10);
    const key = `aidr-read:${day}:${kind}:${itemId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    const body = JSON.stringify({
      item_id: itemId,
      kind,
      channel: readChannelFor(window.location.search),
    });
    const sent =
      typeof navigator.sendBeacon === "function" &&
      navigator.sendBeacon(
        "/api/read",
        new Blob([body], { type: "text/plain" })
      );
    if (!sent) {
      fetch("/api/read", { method: "POST", body, keepalive: true }).catch(
        () => {}
      );
    }
  } catch {}
}
