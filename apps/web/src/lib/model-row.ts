/**
 * What one row of the Models listing says: the model it opens and at most
 * three facts, picked from what sources actually fill in. Scores, sizes and
 * tasks are common; context and price are rare (one model in a thousand has
 * a price), so they rank above the rest only when they exist. Links,
 * stories and the full specs live on the model's page.
 */
import type { BenchmarkDefinition } from "../../worker/model-benchmarks/registry.js";
import { formatScore } from "./benchmark-format";
import {
  formatContext,
  formatParams,
  type ModelRelease,
  type ModelReleaseModel,
  usd,
} from "./model-releases";
import type { Lang } from "./types";

export const ROW_FACTS_MAX = 3;

/** A source's task as a reader reads it: `text+image->text` is `text, image → text`, `text-to-audio` is `text to audio`. */
export function formatTask(task: string): string {
  return task.includes("->")
    ? task.replace(/\+/g, ", ").replace("->", " → ")
    : task.replace(/-/g, " ");
}

/** The model a row opens: a scored one first, then the one named like the family. */
export function leadModel(release: ModelRelease): ModelReleaseModel {
  const named = (m: ModelReleaseModel) => m.name === release.family;
  const scored = (m: ModelReleaseModel) => m.scores.length > 0;
  return (
    release.models.find((m) => scored(m) && named(m)) ??
    release.models.find(scored) ??
    release.models.find(named) ??
    release.models[0]
  );
}

function topScore(
  models: readonly ModelReleaseModel[],
  defs: readonly BenchmarkDefinition[]
): string | null {
  for (const model of models) {
    for (const score of model.scores) {
      const def = defs.find((d) => d.id === score.benchmark);
      if (def?.leaderboard)
        return `${def.label} ${formatScore(score.value, def.unit)}`;
    }
  }
  return null;
}

export function releaseFacts(
  release: ModelRelease,
  defs: readonly BenchmarkDefinition[],
  lang: Lang
): string[] {
  const vi = lang === "vi";
  const lead = leadModel(release);
  const models = [lead, ...release.models.filter((m) => m !== lead)];
  const params = models.flatMap((m) => (m.params === null ? [] : [m.params]));
  const min = Math.min(...params);
  const max = Math.max(...params);
  const context = Math.max(
    ...models.flatMap((m) =>
      m.context_tokens === null ? [] : [m.context_tokens]
    )
  );
  const task = models.find((m) => m.task)?.task;
  const facts = [
    topScore(models, defs),
    params.length === 0
      ? null
      : `${min === max ? formatParams(min) : `${formatParams(min)}–${formatParams(max)}`} ${vi ? "tham số" : "params"}`,
    Number.isFinite(context)
      ? `${formatContext(context)} ${vi ? "ngữ cảnh" : "context"}`
      : null,
    lead.price_in_per_m !== null && lead.price_out_per_m !== null
      ? `${usd(lead.price_in_per_m)} / ${usd(lead.price_out_per_m)} ${vi ? "mỗi 1 triệu token" : "per 1M tokens"}`
      : null,
    release.models.length > 1
      ? `${release.models.length} model${vi ? "" : "s"}`
      : null,
    task ? formatTask(task) : null,
  ];
  return facts.filter((f): f is string => f !== null).slice(0, ROW_FACTS_MAX);
}
