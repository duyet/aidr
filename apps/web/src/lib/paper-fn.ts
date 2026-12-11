import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import type { PaperOfDay } from "./paper";
import { listPapers, loadPaper } from "./paper-queries";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

/** Server fn for `/papers/$date`. Null for a malformed date or a date with
 *  no pick (the route 404s). A failed read throws `paper_unavailable`. */
export const fetchPaper = createServerFn({ method: "GET" })
  .validator((input: { date: string }) => input)
  .handler(async ({ data }): Promise<PaperOfDay | null> => {
    const binding = await db();
    if (!binding) return null;
    try {
      return await loadPaper(readSession(binding), data.date);
    } catch (error) {
      console.error("paper page failed", error);
      // Start serializes a loader error into the page; keep D1 text out.
      throw new Error("paper_unavailable");
    }
  });

/** Server fn for `/papers`: the newest picks, newest first. */
export const fetchPapers = createServerFn({ method: "GET" }).handler(
  async (): Promise<PaperOfDay[]> => {
    const binding = await db();
    if (!binding) return [];
    try {
      return await listPapers(readSession(binding));
    } catch (error) {
      console.error("papers index failed", error);
      throw new Error("papers_unavailable");
    }
  }
);
