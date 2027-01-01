import { normalizeApiBase } from "./settings.js";

export const READ_CHANNEL = "extension";
const STORAGE_KEY = "storyOpenDay";
const claimed = new Set();

/**
 * Where an open is counted.
 * `dialog` — the extension's own story dialog. It is local HTML, not an
 * aidr.today frame, so the website never sees it. This module POSTs
 * /api/read with channel `extension`.
 * `site` — a permalink that loads aidr.today (new tab, modified click,
 * "Open on aidr.today"). The website counts that open. Do not POST.
 * @param {string} surface
 * @returns {"extension" | null}
 */
export function readChannelFor(surface) {
  return surface === "dialog" ? READ_CHANNEL : null;
}

/** Local calendar day, so "once a day" matches the reader's day. */
export function openDay(now = Date.now()) {
  const date = new Date(now);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function readRequest(apiBase, itemId) {
  const id = String(itemId || "").trim();
  return {
    url: `${normalizeApiBase(apiBase)}/api/read`,
    init: {
      method: "POST",
      credentials: "omit",
      keepalive: true,
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({
        item_id: id,
        kind: "open",
        channel: READ_CHANNEL,
      }),
    },
  };
}

function localStore(storage) {
  if (storage) return storage;
  try {
    return globalThis.chrome?.storage?.local || null;
  } catch {
    return null;
  }
}

function postRead(apiBase, itemId, fetchImpl) {
  try {
    const send = fetchImpl || globalThis.fetch;
    if (typeof send !== "function") return;
    const { url, init } = readRequest(apiBase, itemId);
    if (!JSON.parse(init.body).item_id) return;
    void Promise.resolve(send(url, init)).catch(() => {});
  } catch {}
}

/**
 * Count one dialog open. Same story, same local day: one POST.
 * A second call before the first storage read returns does not POST again.
 * The response is ignored. Returns false when nothing was sent.
 */
export async function countStoryOpen({
  itemId,
  apiBase,
  surface = "dialog",
  now = Date.now(),
  storage,
  fetchImpl,
  claims = claimed,
} = {}) {
  if (readChannelFor(surface) !== READ_CHANNEL) return false;
  const id = String(itemId || "").trim();
  if (!id) return false;
  const key = `${openDay(now)}:${id}`;
  if (claims.has(key)) return false;
  claims.add(key);

  const area = localStore(storage);
  if (area?.get) {
    try {
      const day = openDay(now);
      const bag = await area.get(STORAGE_KEY);
      const saved = bag?.[STORAGE_KEY];
      const ids =
        saved?.day === day && Array.isArray(saved.ids) ? saved.ids.slice() : [];
      if (ids.includes(id)) return false;
      ids.push(id);
      await area.set({ [STORAGE_KEY]: { day, ids } });
    } catch {
      // This page already claimed the open, so a retry here will not double.
    }
  }

  postRead(apiBase, id, fetchImpl);
  return true;
}
