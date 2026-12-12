import { NonRetryableError } from "cloudflare:workflows";
import { chunk } from "../chunk.js";
import { recordSourceHealth, recordStep } from "../run-stats.js";
import { emptySourceHealth, type SourceRunHealth } from "../source-health.js";
import { adapters } from "../sources/registry.js";
import {
  describeFetchError,
  isRetryableSourceFailure,
  type SourceFailureReason,
  SourceFetchError,
  sourceFetchFailureReason,
} from "../sources/rss.js";
import { ensureVendorBlogSources } from "../sources/seed.js";
import type { FetchedItem } from "../sources/types.js";
import { safeStep } from "../workflow-step.js";
import {
  type IngestContext,
  SINCE_WINDOW_SEC,
  type SourceRow,
} from "./context.js";

export const SOURCE_FETCH_GROUP = 4;

export type FetchFailureReason = SourceFailureReason;

export interface FetchedSource {
  source: SourceRow;
  items: FetchedItem[];
}

export async function loadSources(ctx: IngestContext): Promise<SourceRow[]> {
  const { step, env, steps } = ctx;
  return safeStep(
    step,
    "load-sources",
    [],
    async () => {
      await ensureVendorBlogSources(env.DB);
      const { results } = await env.DB.prepare(
        "SELECT id, type, config, enabled FROM sources"
      ).all<SourceRow>();
      return results ?? [];
    },
    { steps }
  );
}

export function seedSourceHealth(
  sourceHealth: Record<string, SourceRunHealth>,
  sources: readonly SourceRow[]
): void {
  for (const source of sources) {
    sourceHealth[source.id] = source.enabled
      ? emptySourceHealth()
      : { ...emptySourceHealth(), skipReason: "disabled" };
  }
}

export function enabledSourcesOf(sources: readonly SourceRow[]): SourceRow[] {
  return sources.filter((s) => s.enabled !== 0);
}

export async function fetchSources(
  ctx: IngestContext,
  sources: readonly SourceRow[],
  sourceHealth: Record<string, SourceRunHealth>,
  bySource: Record<string, number>
): Promise<{
  fetchedBySource: FetchedSource[];
  itemsFetched: number;
  fetchFailures: Map<string, FetchFailureReason>;
}> {
  const { step, steps } = ctx;
  const enabledSources = enabledSourcesOf(sources);
  const sinceEpochSec = Math.floor(Date.now() / 1000) - SINCE_WINDOW_SEC;
  const fetchedBySource: FetchedSource[] = [];
  const fetchFailures = new Map<string, FetchFailureReason>();
  let itemsFetched = 0;

  for (const group of chunk(enabledSources, SOURCE_FETCH_GROUP)) {
    const groupResults = await Promise.all(
      group.map((source) =>
        step
          .do<FetchedItem[]>(
            `fetch-${source.id}`,
            {
              retries: { limit: 3, delay: 10_000, backoff: "exponential" },
            },
            async () => {
              const adapter = adapters[source.type];
              if (!adapter) return [];
              let config: Record<string, unknown>;
              try {
                config = JSON.parse(source.config || "{}");
              } catch {
                throw new NonRetryableError(
                  `invalid source config for ${source.id}`
                );
              }
              try {
                return await adapter.fetchItems(config, sinceEpochSec, {
                  githubToken: ctx.env.GITHUB_ALERT_TOKEN,
                });
              } catch (error) {
                if (
                  error instanceof SourceFetchError &&
                  !isRetryableSourceFailure(error)
                ) {
                  throw new NonRetryableError(
                    `SourceFetchError: ${error.message}`
                  );
                }
                throw error;
              }
            }
          )
          .catch((error: unknown) => {
            console.error(
              `fetch-${source.id} step failed:`,
              describeFetchError(error)
            );
            const reason = sourceFetchFailureReason(error) ?? "fetch_failed";
            fetchFailures.set(source.id, reason);
            return [] as FetchedItem[];
          })
      )
    );
    for (let j = 0; j < group.length; j++) {
      const source = group[j];
      const items = groupResults[j];
      fetchedBySource.push({ source, items });
      itemsFetched += items.length;
      bySource[source.id] = (bySource[source.id] ?? 0) + items.length;
      recordSourceHealth(sourceHealth, source.id, {
        fetched: items.length,
      });
    }
  }
  recordStep(
    steps,
    "fetch",
    `${itemsFetched} items from ${enabledSources.length} sources`,
    sources.length > enabledSources.length
      ? `${sources.length - enabledSources.length} disabled`
      : undefined
  );
  return { fetchedBySource, itemsFetched, fetchFailures };
}
