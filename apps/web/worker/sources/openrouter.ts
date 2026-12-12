import { openRouterReleaseFacts } from "../model-releases/facts.js";
import { asArray, asRecord, asString, fetchSourceJson } from "./http.js";
import { clipFeedSummary } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

function perMillion(value: unknown): string | null {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0) return null;
  return `$${Number((price * 1_000_000).toFixed(2))}`;
}

function modelSummary(model: Record<string, unknown>): string | undefined {
  const parts: string[] = [];
  const description = asString(model.description).replace(/\s+/g, " ");
  if (description) parts.push(clipFeedSummary(description));
  const context = Number(model.context_length);
  if (Number.isFinite(context) && context > 0) {
    parts.push(`Context window: ${context.toLocaleString("en-US")} tokens.`);
  }
  const pricing = asRecord(model.pricing);
  const input = perMillion(pricing.prompt);
  const output = perMillion(pricing.completion);
  if (input && output) {
    parts.push(`Price per million tokens: ${input} input, ${output} output.`);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export const openRouterAdapter: SourceAdapter = {
  type: "openrouter",

  async fetchItems(_config, sinceEpochSec) {
    const data = await fetchSourceJson(
      "https://openrouter.ai/api/v1/models",
      "openrouter models"
    );
    const items: FetchedItem[] = [];
    for (const entry of asArray(asRecord(data).data)) {
      const model = asRecord(entry);
      const id = asString(model.id);
      const name = asString(model.name);
      const created = Number(model.created);
      if (!id || !name || id.includes(":") || id.startsWith("~")) continue;
      if (!Number.isFinite(created) || created < sinceEpochSec) continue;
      const url = `https://openrouter.ai/${id}`;
      const modelRelease = openRouterReleaseFacts(model);
      items.push({
        externalId: id,
        url,
        title: `${name} is now on OpenRouter`,
        summary: modelSummary(model),
        publishedAt: created * 1000,
        sources: [{ kind: "source", url, postedAt: created }],
        ...(modelRelease ? { modelRelease } : {}),
      });
    }
    return items;
  },
};
