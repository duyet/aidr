import { describe, expect, it, vi } from "vitest";
import { readContentState } from "./content-version";
import { contentVersionDb } from "./content-version.fixture";
import {
  contentChanged,
  isEditionDocumentPath,
  isEditionPath,
  withEditionEdgePolicy,
} from "./edge-policy";

const FEED = "public, max-age=60, s-maxage=120, stale-while-revalidate=300";
const purged = { version: 7, changedAt: 1, purged: true };

function feed(headers: Record<string, string> = {}, status = 200): Response {
  return new Response(status === 200 ? "{}" : null, {
    status,
    headers: { "cache-control": FEED, ...headers },
  });
}

describe("withEditionEdgePolicy", () => {
  it("keeps an edition response at the edge until a purge, and leaves the browser policy alone", () => {
    const out = withEditionEdgePolicy(feed(), purged);
    expect(out.headers.get("cache-tag")).toBe("edition");
    expect(out.headers.get("cloudflare-cdn-cache-control")).toBe(
      "max-age=900, stale-while-revalidate=300"
    );
    expect(out.headers.get("cache-control")).toBe(FEED);
  });

  // Without proof that the last purge worked, a long edge lifetime would
  // show the previous edition after a publish.
  it("keeps the short lifetime when the current version is not purged", () => {
    for (const state of [null, { ...purged, purged: false }]) {
      const out = withEditionEdgePolicy(feed(), state);
      expect(out.headers.get("cache-tag")).toBe("edition");
      expect(out.headers.has("cloudflare-cdn-cache-control")).toBe(false);
    }
  });

  it("never touches a response a shared cache must not store", () => {
    for (const response of [
      feed({ "cache-control": "private, no-store" }),
      feed({ "set-cookie": "lang=en" }),
      feed({}, 304),
      feed({}, 500),
    ]) {
      const out = withEditionEdgePolicy(response, purged);
      expect(out.headers.has("cache-tag")).toBe(false);
      expect(out.headers.has("cloudflare-cdn-cache-control")).toBe(false);
    }
  });

  it("covers the surfaces that show the current edition", () => {
    for (const path of [
      "/",
      "/api/feed",
      "/feed.json",
      "/api/public",
      "/api/feed/freshness",
      "/feed.xml",
      "/rss.xml",
    ]) {
      expect(isEditionPath(path), path).toBe(true);
    }
    // A story or an admin call is not purged with the edition.
    for (const path of ["/74c9e10c", "/api/admin/items", "/api/thumb/x"]) {
      expect(isEditionPath(path), path).toBe(false);
    }
    expect(isEditionDocumentPath("/")).toBe(true);
    expect(isEditionDocumentPath("/api/feed")).toBe(false);
  });
});

describe("contentChanged", () => {
  it("bumps before it purges, then records the purge", async () => {
    const db = contentVersionDb();
    const seen: (number | undefined)[] = [];
    const purge = vi.fn(async () => {
      seen.push((await readContentState(db))?.version);
      return true;
    });
    const result = await contentChanged({ DB: db }, { bump: true }, purge);
    expect(result).toEqual({ version: 2, purged: true });
    // A purge before the bump would let a render of the old version refill
    // the edge under the new one.
    expect(seen).toEqual([2]);
    expect(await readContentState(db)).toMatchObject({
      version: 2,
      purged: true,
    });
  });

  it("leaves the version unvouched when the purge fails", async () => {
    const db = contentVersionDb();
    const result = await contentChanged(
      { DB: db },
      { bump: true },
      async () => false
    );
    expect(result).toEqual({ version: 2, purged: false });
    expect((await readContentState(db))?.purged).toBe(false);
  });

  it("purges again without a new version", async () => {
    const db = contentVersionDb();
    const purge = vi.fn(async () => true);
    const result = await contentChanged({ DB: db }, { bump: false }, purge);
    expect(result).toEqual({ version: 1, purged: true });
    expect(purge).toHaveBeenCalledOnce();
  });

  it("does nothing, and does not throw, before the migration", async () => {
    const purge = vi.fn(async () => true);
    expect(
      await contentChanged(
        { DB: contentVersionDb(false) },
        { bump: true },
        purge
      )
    ).toEqual({ version: null, purged: false });
    expect(await contentChanged({}, { bump: true }, purge)).toEqual({
      version: null,
      purged: false,
    });
    expect(purge).not.toHaveBeenCalled();
  });
});
