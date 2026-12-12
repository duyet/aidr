/**
 * An ingest run tells the site its content changed. The defects guarded: a
 * dry run purging the live site, a purge sent from the Workflow's own
 * entrypoint (which reaches no public response), and a failed call leaving
 * the Worker cache on the previous edition.
 */
import { describe, expect, it, vi } from "vitest";
import { readContentState } from "../../src/lib/content-version";
import { contentVersionDb } from "../../src/lib/content-version.fixture";
import { announceContentChange } from "../ingest/announce-content";
import type { IngestContext } from "../ingest/context";

function ctx(db: D1Database, dryRun = false): IngestContext {
  return {
    env: { DB: db, NEWS_ADMIN_TOKEN: "secret" },
    mode: { dryRun, steps: null },
    step: { do: (_name: string, fn: () => unknown) => fn() },
  } as unknown as IngestContext;
}

describe("announceContentChange", () => {
  it("posts the change to the site's own entrypoint as an admin", async () => {
    const self = vi.fn(async (_request: Request) => Response.json({}));
    await announceContentChange(
      ctx(contentVersionDb()),
      "edge-purge-items",
      true,
      async () => self
    );
    const request = self.mock.calls[0][0];
    expect(new URL(request.url).pathname).toBe("/api/admin/content/changed");
    expect(request.method).toBe("POST");
    expect(request.headers.get("authorization")).toBe("Bearer secret");
    expect(await request.json()).toEqual({ bump: true });
  });

  it("changes nothing on a dry run", async () => {
    const db = contentVersionDb();
    const self = vi.fn(async () => Response.json({}));
    await announceContentChange(
      ctx(db, true),
      "edge-purge-items",
      true,
      async () => self
    );
    expect(self).not.toHaveBeenCalled();
    expect((await readContentState(db))?.version).toBe(1);
  });

  it("still moves the version when the site cannot be reached", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = contentVersionDb();
    await expect(
      announceContentChange(ctx(db), "edge-purge-content", true, async () => {
        throw new Error("no default entrypoint to call");
      })
    ).resolves.toBeUndefined();
    // The Worker cache keys on the version, so it drops the old edition; the
    // edge was not purged, so it keeps the short lifetime.
    expect(await readContentState(db)).toMatchObject({
      version: 2,
      purged: false,
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does not move the version for a repeat purge that failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = contentVersionDb();
    await announceContentChange(
      ctx(db),
      "edge-purge-final",
      false,
      async () => async () => new Response(null, { status: 500 })
    );
    expect((await readContentState(db))?.version).toBe(1);
    vi.restoreAllMocks();
  });
});
