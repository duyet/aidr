import { enrichMissingContent } from "../enrich.js";
import type { FetchedItem } from "../sources/types.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext, NewRow } from "./context.js";

interface EnrichmentDiff {
  id: string;
  summary?: string;
  imageUrl?: string;
  mediaManifest?: FetchedItem["mediaManifest"];
}

export function applyEnrichment(
  rows: readonly NewRow[],
  enrichment: readonly EnrichmentDiff[]
): NewRow[] {
  const enrichmentById = new Map(enrichment.map((e) => [e.id, e]));
  return rows.map((row) => {
    const e = enrichmentById.get(row.id);
    if (!e) return row;
    return {
      ...row,
      item: {
        ...row.item,
        summary: e.summary ?? row.item.summary,
        imageUrl: e.imageUrl ?? row.item.imageUrl,
        mediaManifest: e.mediaManifest ?? row.item.mediaManifest,
      },
    };
  });
}

export async function enrichNewRows(
  ctx: IngestContext,
  newRows: readonly NewRow[]
): Promise<NewRow[]> {
  const enrichment = await safeStep(
    ctx.step,
    "enrich",
    [] as EnrichmentDiff[],
    async () => {
      if (newRows.length === 0) return [];
      const drafts = newRows.map((row) => ({ ...row.item }));
      await enrichMissingContent(drafts);
      return newRows.map((row, i) => ({
        id: row.id,
        summary: drafts[i].summary,
        imageUrl: drafts[i].imageUrl,
        mediaManifest: drafts[i].mediaManifest,
      }));
    }
  );
  return applyEnrichment(newRows, enrichment);
}
