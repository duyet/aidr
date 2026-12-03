#!/usr/bin/env tsx
/**
 * Read-only report for #728 and #733: published stories that carry the
 * picture or share card of a merged member whose headline has little in
 * common with theirs, and the ones that lead with it. SELECTs only
 * (`wranglerSelect`). A story in `leadingCanonicals` shows another story's
 * card; `agent unmerge` removes the foreign asset when it restores the loser.
 *
 * Usage: pnpm --filter @aidr/web exec tsx --env-file=../../.env.local scripts/unmerge-foreign-media.ts
 */
import {
  type MediaCheckRow,
  reportForeignMedia,
} from "../worker/unmerge/foreign-media";
import { wranglerSelect, wranglerSelectTotals } from "./cf-d1";

const COLUMNS = "id, source_id, url, title, image_url";

function main(): void {
  const members = wranglerSelect(
    `SELECT ${COLUMNS}, duplicate_of FROM items
     WHERE status = 'merged' AND duplicate_of IS NOT NULL
       AND duplicate_of IN (SELECT id FROM items WHERE status = 'published')`
  ) as unknown as (MediaCheckRow & { duplicate_of: string })[];
  const membersOf = new Map<string, MediaCheckRow[]>();
  for (const m of members) {
    const list = membersOf.get(m.duplicate_of) ?? [];
    list.push({ ...m, media_manifest: null });
    membersOf.set(m.duplicate_of, list);
  }
  const canonicals: MediaCheckRow[] = [];
  const ids = [...membersOf.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    canonicals.push(
      ...(wranglerSelect(
        `SELECT ${COLUMNS}, media_manifest FROM items
         WHERE status = 'published' AND id IN (${batch.map((id) => `'${id}'`).join(", ")})`
      ) as unknown as MediaCheckRow[])
    );
  }
  const report = reportForeignMedia(canonicals, membersOf);
  process.stdout.write(
    `${JSON.stringify(
      {
        publishedWithMembers: canonicals.length,
        mergedMembers: members.length,
        ...report,
        leadingCount: report.leadingCanonicals.length,
        leadingCanonicals: report.leadingCanonicals.map((id) => id.slice(0, 8)),
        readOnly: wranglerSelectTotals,
      },
      null,
      2
    )}\n`
  );
}

main();
