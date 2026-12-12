const PREFIX = "aidr:json:";
const inflight = new Map<string, Promise<unknown | null>>();

interface StoredJson {
  t: number;
  data: unknown;
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function getCachedJson<T>(url: string, ttlMs: number): T | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(PREFIX + url);
    if (!raw) return null;
    const entry = JSON.parse(raw) as StoredJson;
    if (typeof entry.t !== "number" || Date.now() - entry.t > ttlMs) {
      return null;
    }
    return entry.data as T;
  } catch {
    return null;
  }
}

export function fetchJson<T>(url: string): Promise<T | null> {
  let p = inflight.get(url) as Promise<T | null> | undefined;
  if (!p) {
    p = fetch(url)
      .then((res) => {
        if (!res.ok) return null;
        return (res.json() as Promise<T>).then((data) => {
          const cc = res.headers.get("cache-control") ?? "";
          if (/\bpublic\b/.test(cc)) writeJson(url, data);
          return data;
        });
      })
      .catch(() => null)
      .then((res) => {
        if (res === null) inflight.delete(url);
        return res;
      });
    inflight.set(url, p);
  }
  return p;
}

function writeJson(url: string, data: unknown): void {
  const s = storage();
  if (!s) return;
  try {
    s.setItem(PREFIX + url, JSON.stringify({ t: Date.now(), data }));
  } catch {}
}
