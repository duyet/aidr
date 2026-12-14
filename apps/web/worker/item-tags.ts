import type { FacetTag } from "../src/lib/tag-facets.js";
import { deriveFacets, type FacetInput } from "./tag-facets.js";

/** The UTC day a story was ingested, the `item_tags.day` of its rows. */
export function ingestDay(fetchedAtSec: number): string {
  return new Date(fetchedAtSec * 1000).toISOString().slice(0, 10);
}

export function rowsJson(tags: readonly FacetTag[]): string {
  return JSON.stringify(
    tags.map((t) => [
      t.facet,
      t.value,
      t.source,
      Number(t.confidence.toFixed(3)),
    ])
  );
}

export const UPSERT_ITEM_TAGS_SQL = `INSERT INTO item_tags (item_id, facet, value, source, confidence, day)
  SELECT ?1, json_extract(j.value, '$[0]'), json_extract(j.value, '$[1]'),
         json_extract(j.value, '$[2]'), json_extract(j.value, '$[3]'), ?2
  FROM json_each(?3) AS j WHERE true
  ON CONFLICT (item_id, facet, value) DO UPDATE SET
    source = excluded.source,
    confidence = excluded.confidence,
    day = excluded.day
  WHERE item_tags.source IS NOT excluded.source
     OR item_tags.confidence IS NOT excluded.confidence
     OR item_tags.day IS NOT excluded.day`;

export const DELETE_STALE_ITEM_TAGS_SQL = `DELETE FROM item_tags
  WHERE item_id = ?1
    AND facet || ':' || value NOT IN (
      SELECT json_extract(j.value, '$[0]') || ':' || json_extract(j.value, '$[1]')
      FROM json_each(?2) AS j
    )`;

/**
 * Makes a story's `item_tags` rows equal `tags`: rows it no longer has go,
 * new rows are added, and a row whose source, confidence and day are
 * unchanged is not written. A rerun with the same tags changes 0 rows.
 */
export function itemTagStatements(
  db: D1Database,
  itemId: string,
  day: string,
  tags: readonly FacetTag[]
): D1PreparedStatement[] {
  const json = rowsJson(tags);
  return [
    db.prepare(DELETE_STALE_ITEM_TAGS_SQL).bind(itemId, json),
    db.prepare(UPSERT_ITEM_TAGS_SQL).bind(itemId, day, json),
  ];
}

export function facetTagStatements(
  db: D1Database,
  itemId: string,
  fetchedAtSec: number,
  input: FacetInput
): D1PreparedStatement[] {
  return itemTagStatements(
    db,
    itemId,
    ingestDay(fetchedAtSec),
    deriveFacets(input)
  );
}
