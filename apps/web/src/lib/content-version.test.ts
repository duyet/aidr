import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { contentVersionDb } from "./content-version.fixture";

/**
 * The content version decides which cached copy a reader gets, so its rules
 * are the difference between "fresh right after a publish" and "the previous
 * edition for another quarter of an hour".
 */
describe("content version", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T00:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("starts unpurged, so a fresh install keeps the short edge lifetime", async () => {
    const { readContentState } = await import("./content-version");
    const state = await readContentState(contentVersionDb());
    expect(state).toMatchObject({ version: 1, purged: false });
  });

  it("reads nothing before the migration, instead of failing the request", async () => {
    const { readContentState } = await import("./content-version");
    expect(await readContentState(contentVersionDb(false))).toBeNull();
    expect(await readContentState(undefined)).toBeNull();
  });

  it("vouches for a purge only while the version it purged is current", async () => {
    const { bumpContentVersion, markEdgePurged, readContentState } =
      await import("./content-version");
    const db = contentVersionDb();
    const second = await bumpContentVersion(db, 1000);
    expect(second).toBe(2);
    await markEdgePurged(db, 2);
    expect(await readContentState(db)).toEqual({
      version: 2,
      changedAt: 1000,
      purged: true,
    });

    // The next change is not purged yet: the edge must fall back at once.
    await bumpContentVersion(db, 2000);
    expect((await readContentState(db))?.purged).toBe(false);
    // A purge sent for version 2 that lands late says nothing about 3.
    await markEdgePurged(db, 2);
    expect((await readContentState(db))?.purged).toBe(false);
  });

  it("reuses a read for 30 seconds on pages no shared cache stores", async () => {
    const { bumpContentVersion, recentContentState } = await import(
      "./content-version"
    );
    const db = contentVersionDb();
    expect((await recentContentState(db))?.version).toBe(1);
    await bumpContentVersion(db, 1000);
    vi.advanceTimersByTime(29_000);
    expect((await recentContentState(db))?.version).toBe(1);
    vi.advanceTimersByTime(2000);
    expect((await recentContentState(db))?.version).toBe(2);
  });
});
