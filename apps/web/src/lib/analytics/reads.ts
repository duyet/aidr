import type { ReadChannel, ReadKind } from "../../../worker/reads";
import { abGoal } from "../ab";
import { onHumanAction } from "./human";
import { landingChannel, readCampaign } from "./landing";

export type ReadSignal = "load" | "act" | "upgrade";

export function readChannelFor(search: string): ReadChannel {
  return landingChannel(readCampaign(search)) ?? "web";
}

const pendingOpens = new Set<string>();
let personActed = false;
let armed = false;

function dayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function send(itemId: string, kind: ReadKind, signal: ReadSignal): void {
  const body = JSON.stringify({
    item_id: itemId,
    kind,
    channel: readChannelFor(window.location.search),
    ...(kind === "open"
      ? { signal, webdriver: navigator.webdriver === true }
      : {}),
  });
  const sent =
    typeof navigator.sendBeacon === "function" &&
    navigator.sendBeacon("/api/read", new Blob([body], { type: "text/plain" }));
  if (!sent) {
    fetch("/api/read", { method: "POST", body, keepalive: true }).catch(
      () => {}
    );
  }
}

function arm(): void {
  if (armed || typeof window === "undefined") return;
  armed = true;
  onHumanAction(() => {
    personActed = true;
    for (const itemId of pendingOpens) send(itemId, "open", "upgrade");
    pendingOpens.clear();
  });
}

/**
 * One open per story per tab per day. A load is unsure until a person acts,
 * and that act sends one upgrade so the same open is not counted twice. A tap
 * that is itself the open sends act. After the first act, a later open in this
 * tab is act, one class, with no load in front of it.
 */
export function recordRead(
  itemId: string,
  kind: ReadKind,
  signal: ReadSignal = "load"
): void {
  abGoal("story");
  try {
    const day = dayStamp();
    if (signal === "upgrade") {
      const key = `aidr-read-human:${day}:${itemId}`;
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch {}
      pendingOpens.delete(itemId);
      send(itemId, kind, "upgrade");
      return;
    }
    const key = `aidr-read:${day}:${kind}:${itemId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {}
    const webdriver = navigator.webdriver === true;
    const effective: ReadSignal =
      signal === "load" && personActed && kind === "open" ? "act" : signal;
    send(itemId, kind, effective);
    if (effective === "act" && !webdriver) personActed = true;
    if (kind === "open" && effective === "load" && !webdriver) {
      pendingOpens.add(itemId);
      arm();
    }
  } catch {}
}
