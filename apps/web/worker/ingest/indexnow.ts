import { archiveDateOfSec, dayArchivePath } from "../../src/lib/day-archive.js";
import { absoluteSiteUrl } from "../../src/lib/locale-url.js";
import { storyPath } from "../../src/lib/slug.js";
import type { Lang } from "../../src/lib/types.js";
import { recordStep } from "../run-stats.js";
import { safeErrorMessage, safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

/**
 * Public by design: IndexNow proves the sender owns the site by reading this
 * key from `/{key}.txt` (`public/`). To change it, rename that file too.
 */
export const INDEXNOW_KEY = "91e0667b6e0c3acdc81d1e1e0574058a";

const INDEXNOW_ENDPOINT = "https://api.indexnow.org/indexnow";
const TIMEOUT_MS = 5000;
const LANGS: readonly Lang[] = ["vi", "en"];

/** What one run put on the site. */
export interface RunChanges {
  /** The rows this run wrote as published, new to the site in both languages. */
  publishedRows: readonly { id: string; item: { publishedAt: number } }[];
  /** Stories whose text in one language was written by a backfill in this run. */
  rewritten: Readonly<Record<Lang, readonly string[]>>;
}

/**
 * The canonical addresses a run changed, each once: its new stories in both
 * languages, a backfilled story in the language it got its text in, and, when
 * a story is new, the home pages and the days the new stories belong to.
 */
export function indexNowUrls({
  publishedRows,
  rewritten,
}: RunChanges): string[] {
  const days = new Set(
    publishedRows.flatMap((row) => archiveDateOfSec(row.item.publishedAt) ?? [])
  );
  const fresh =
    publishedRows.length > 0
      ? ["/", ...[...days].map((day) => dayArchivePath(day))]
      : [];
  const urls = LANGS.flatMap((lang) =>
    [
      ...fresh,
      ...publishedRows.map((row) => storyPath(row)),
      ...rewritten[lang].map((id) => storyPath({ id })),
    ].map((path) => absoluteSiteUrl(path, lang))
  );
  return [...new Set(urls)];
}

function outcome(
  count: number,
  status: number | null
): { action: string; reason: string } {
  if (status === null)
    return { action: `${count} URLs not sent`, reason: "no answer" };
  const reason = `HTTP ${status}`;
  if (status === 200 || status === 202)
    return { action: `sent ${count} URLs`, reason };
  // "failed" alerts the owner. 400, 403 and 422 mean a wrong key or address and
  // stay until someone fixes them; 429 and 5xx pass by themselves.
  return status < 500 && status !== 429
    ? { action: `failed to send ${count} URLs`, reason }
    : { action: `${count} URLs not taken`, reason };
}

/**
 * Tells search engines (Bing, Yandex, Naver and others, not Google) what this
 * run changed, in one POST. The run already holds the list, so nothing is read
 * from D1 or stored. One try: whatever the answer, the run goes on.
 */
export async function submitIndexNow(
  ctx: IngestContext,
  changes: RunChanges
): Promise<void> {
  const { step, env, steps, mode } = ctx;
  const skip = (reason: string) =>
    recordStep(steps, "indexnow", "skipped", reason);
  if (mode.dryRun) return skip("dry run: nothing announced");
  if (env.INDEXNOW_ENABLED !== "true") return skip("not the deployed Worker");
  const urlList = indexNowUrls(changes);
  if (urlList.length === 0) return skip("nothing new");

  const result = await safeStep(
    step,
    "indexnow",
    null as { status: number | null } | null,
    async () => {
      try {
        const response = await fetch(INDEXNOW_ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({
            host: new URL(urlList[0]).host,
            key: INDEXNOW_KEY,
            urlList,
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        await response.body?.cancel();
        return { status: response.status };
      } catch (error) {
        console.warn(`indexnow: no answer: ${safeErrorMessage(error)}`);
        return { status: null };
      }
    },
    { steps }
  );
  if (!result) return;
  const { action, reason } = outcome(urlList.length, result.status);
  recordStep(steps, "indexnow", action, reason);
}
