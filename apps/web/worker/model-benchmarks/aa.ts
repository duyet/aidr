/**
 * Artificial Analysis, the optional second source. It needs a free API key
 * (the AA_API_KEY Worker secret, sent as `x-api-key`); without one nothing
 * here runs and no request is made. Only the documented JSON API is read,
 * never the site's HTML. The attribution AA asks for ("Artificial Analysis"
 * with a link) is shown beside every AA score.
 *
 * UNVERIFIED against the live API: the owner had no key when this was
 * written, so the response shape below is the one AA's public API docs
 * describe (`data[]` with `name`, `slug`, `release_date`,
 * `model_creator.name` and an `evaluations` object). A response of another
 * shape yields no rows, which the sync treats as a failed fetch and keeps
 * what is stored.
 */
import { fetchWithApiKeys, parseApiKeys } from "../api-keys.js";
import { SOURCE_USER_AGENT } from "../sources/http.js";
import { BENCHMARKS, beats } from "./registry.js";
import type { SourceRow } from "./source-rows.js";

export const AA_MODELS_URL =
  "https://artificialanalysis.ai/api/v2/language/models/free";
export const AA_SITE_URL = "https://artificialanalysis.ai/";
const FETCH_TIMEOUT_MS = 20_000;

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** AA's models as source rows, one per model and registry benchmark that
 *  names an `aa` field. */
export function aaSourceRows(body: unknown): SourceRow[] {
  const data = Array.isArray(body) ? body : rec(body).data;
  const out: SourceRow[] = [];
  for (const entry of Array.isArray(data) ? data : []) {
    const model = rec(entry);
    const name = text(model.name);
    const org = text(rec(model.model_creator).name);
    const asOf = text(model.release_date).slice(0, 10);
    if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) continue;
    const slug = text(model.slug);
    const evaluations = rec(model.evaluations);
    for (const def of BENCHMARKS) {
      if (!def.aa) continue;
      const raw = evaluations[def.aa.field];
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      const value = Number((raw * def.aa.factor).toFixed(6));
      if (value < 0 || (def.unit === "pct" && value > 100.0001)) continue;
      out.push({
        source: "aa",
        benchmark: def.id,
        sourceModel: name,
        sourceOrg: org,
        value,
        asOf,
        url: slug ? `${AA_SITE_URL}models/${slug}` : null,
        cost: null,
        variant: slug || name,
      });
    }
  }
  return collapse(out);
}

/** AA may list one model name twice; keep the best, ties by variant. */
function collapse(rows: SourceRow[]): SourceRow[] {
  const best = new Map<string, SourceRow>();
  for (const row of rows) {
    const def = BENCHMARKS.find((b) => b.id === row.benchmark);
    const key = `${row.benchmark}\n${row.sourceModel}\n${row.sourceOrg}`;
    const kept = best.get(key);
    if (
      !kept ||
      (def && beats(def, row.value, kept.value)) ||
      (row.value === kept.value && row.variant < kept.variant)
    )
      best.set(key, row);
  }
  return [...best.values()];
}

/** Rows from AA, or null when no key is set. `apiKey` may be a comma-separated chain. Throws on a failed request. */
export async function fetchAaRows(
  apiKey: string | undefined,
  fetcher: typeof fetch = fetch
): Promise<SourceRow[] | null> {
  const keys = parseApiKeys(apiKey, "AA_API_KEY");
  if (keys.length === 0) return null;
  const res = await fetchWithApiKeys("aa", keys, (key) =>
    fetcher(AA_MODELS_URL, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        Accept: "application/json",
        "User-Agent": SOURCE_USER_AGENT,
        "x-api-key": key,
      },
    })
  );
  if (!res.ok) throw new Error(`artificial analysis returned ${res.status}`);
  return aaSourceRows(await res.json());
}
