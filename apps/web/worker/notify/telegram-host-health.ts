/**
 * Hosts Telegram could not fetch media from, remembered for the life of this
 * isolate. After Telegram's fetcher is refused (`failed to get HTTP URL
 * content`) and the Worker's own download of the same file fails too, the
 * host is not worth another Bot API call or download for a while: later
 * stories skip straight to the next fallback (another image, then text with
 * the publisher preview) and save the subrequests (#1143, #1144).
 *
 * In memory only. A fresh isolate asks Telegram once more, which is the
 * cheap way to notice a host that recovered.
 */

const REJECTED_TTL_MS = 60 * 60 * 1000;
const MAX_HOSTS = 200;

const rejected = new Map<string, number>();

/** Telegram's fetcher was refused by the host, as opposed to a file that is
 *  too big or the wrong type (those say nothing about the host). */
export function isHostFetchRejection(description: string | undefined): boolean {
  return (
    description !== undefined &&
    /failed to get HTTP URL content|WEBPAGE_CURL_FAILED/i.test(description)
  );
}

export function markMediaHostRejected(host: string, now = Date.now()): void {
  if (!host || host === "invalid") return;
  if (rejected.size >= MAX_HOSTS) {
    const oldest = rejected.keys().next().value;
    if (oldest !== undefined) rejected.delete(oldest);
  }
  rejected.delete(host);
  rejected.set(host, now + REJECTED_TTL_MS);
}

export function isMediaHostRejected(host: string, now = Date.now()): boolean {
  const until = rejected.get(host);
  if (until === undefined) return false;
  if (until <= now) {
    rejected.delete(host);
    return false;
  }
  return true;
}

export function resetMediaHostHealth(): void {
  rejected.clear();
}

/** One alert per reason set per window: the same refused host would otherwise
 *  raise a new Bugsink issue for every story it breaks. */
const ALERT_WINDOW_MS = 60 * 60 * 1000;
const alerted = new Map<string, number>();

export function shouldAlertOnce(key: string, now = Date.now()): boolean {
  const last = alerted.get(key);
  if (last !== undefined && now - last < ALERT_WINDOW_MS) return false;
  if (alerted.size >= MAX_HOSTS) alerted.clear();
  alerted.set(key, now);
  return true;
}

export function resetAlertDedupe(): void {
  alerted.clear();
}
