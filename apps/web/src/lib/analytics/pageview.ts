import { onHumanAction } from "./human";

type PageSignal = "load" | "act" | "upgrade";

let sawHuman = false;
let pendingPath: string | null = null;
let armed = false;

function send(path: string, signal: PageSignal): void {
  try {
    const body = JSON.stringify({
      path,
      signal,
      webdriver: navigator.webdriver === true,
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
  } catch {
    // A counter must not break the page.
  }
}

/**
 * One class per page. The first view of a tab is a load (not sure) until a
 * person acts, and that act upgrades the same view. The next navigation in
 * this tab is already a person, so it sends act once and does not also load.
 */
export function reportPageView(pathname: string): void {
  if (typeof window === "undefined") return;
  if (navigator.webdriver === true) {
    pendingPath = null;
    send(pathname, "load");
    return;
  }
  if (sawHuman) {
    pendingPath = null;
    send(pathname, "act");
    return;
  }
  pendingPath = pathname;
  send(pathname, "load");
  if (armed) return;
  armed = true;
  onHumanAction(() => {
    sawHuman = true;
    const path = pendingPath;
    pendingPath = null;
    if (path) send(path, "upgrade");
  });
}
