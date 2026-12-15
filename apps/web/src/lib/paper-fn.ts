import { createServerFn } from "@tanstack/react-start";
import { readSession } from "./db";
import type { PaperOfDay } from "./paper";
import type { PaperBoard, PaperCard } from "./paper-board";
import {
  loadPaperBoard,
  loadPaperDay,
  loadRankedPaper,
} from "./paper-board-queries";
import type { Lang } from "./types";

async function db(): Promise<D1Database | undefined> {
  const { env } = await import("cloudflare:workers");
  return (env as { DB?: D1Database }).DB;
}

function langOf(value: unknown): Lang {
  return value === "vi" ? "vi" : "en";
}

export const fetchPaperBoard = createServerFn({ method: "GET" })
  .validator((input: { lang: Lang }) => ({ lang: langOf(input.lang) }))
  .handler(async ({ data }): Promise<PaperBoard> => {
    const binding = await db();
    if (!binding)
      return {
        pick: null,
        earlier: [],
        pickCard: null,
        cards: [],
        quadrant: [],
      };
    try {
      return await loadPaperBoard(readSession(binding), data.lang);
    } catch (error) {
      console.error("papers board failed", error);
      throw new Error("papers_unavailable");
    }
  });

export const fetchRankedPaper = createServerFn({ method: "GET" })
  .validator((input: { paperId: string; lang: Lang }) => ({
    paperId: typeof input.paperId === "string" ? input.paperId : "",
    lang: langOf(input.lang),
  }))
  .handler(async ({ data }): Promise<PaperCard | null> => {
    const binding = await db();
    if (!binding || !data.paperId) return null;
    try {
      return await loadRankedPaper(
        readSession(binding),
        data.paperId,
        data.lang
      );
    } catch (error) {
      console.error("ranked paper failed", error);
      throw new Error("paper_unavailable");
    }
  });

export const fetchPaperDay = createServerFn({ method: "GET" })
  .validator((input: { date: string; lang: Lang }) => ({
    date: input.date,
    lang: langOf(input.lang),
  }))
  .handler(
    async ({
      data,
    }): Promise<{ paper: PaperOfDay; card: PaperCard | null } | null> => {
      const binding = await db();
      if (!binding) return null;
      try {
        return await loadPaperDay(readSession(binding), data.date, data.lang);
      } catch (error) {
        console.error("paper page failed", error);
        throw new Error("paper_unavailable");
      }
    }
  );
