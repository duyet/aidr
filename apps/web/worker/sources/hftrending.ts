import { INGEST_ALARM_INTERVAL_MS } from "../ingest-schedule.js";
import { HF_MODEL_EXPAND, hfReleaseFacts } from "../model-releases/facts.js";
import { isReleaseRepo } from "./hfmodels.js";
import {
  asArray,
  asRecord,
  asString,
  configuredMaxItems,
  fetchSourceJson,
} from "./http.js";
import type { FetchedItem, SourceAdapter } from "./types.js";

const TRENDING_MAX_AGE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

function rotatingWindow<T>(
  ranked: readonly T[],
  maxItems: number,
  nowMs: number
): T[] {
  if (ranked.length <= maxItems) return [...ranked];
  const slot = Math.floor(nowMs / INGEST_ALARM_INTERVAL_MS);
  const start = (slot * maxItems) % ranked.length;
  return Array.from(
    { length: maxItems },
    (_, i) => ranked[(start + i) % ranked.length]
  );
}

export const hfTrendingAdapter: SourceAdapter = {
  type: "hftrending",

  async fetchItems(config) {
    const data = await fetchSourceJson(
      `https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=30${HF_MODEL_EXPAND}`,
      "hf trending models"
    );
    const nowMs = Date.now();
    const minCreatedMs = nowMs - TRENDING_MAX_AGE_DAYS * DAY_MS;
    const ranked: { id: string; item: FetchedItem; trendingScore: number }[] =
      [];
    for (const entry of asArray(data)) {
      const model = asRecord(entry);
      const id = asString(model.id);
      const tags = asArray(model.tags).filter(
        (tag): tag is string => typeof tag === "string"
      );
      const publishedAt = Date.parse(asString(model.createdAt));
      if (!id.includes("/") || model.private === true) continue;
      if (!Number.isFinite(publishedAt) || publishedAt < minCreatedMs) continue;
      if (!isReleaseRepo(id, tags)) continue;
      const org = id.slice(0, id.indexOf("/"));
      const modelName = id.slice(id.indexOf("/") + 1);
      const pipeline = asString(model.pipeline_tag);
      const library = asString(model.library_name);
      const facts = [
        pipeline ? `task: ${pipeline}` : "",
        library ? `library: ${library}` : "",
        typeof model.likes === "number" ? `${model.likes} likes` : "",
        typeof model.downloads === "number"
          ? `${model.downloads} downloads`
          : "",
      ].filter(Boolean);
      const url = `https://huggingface.co/${id}`;
      const modelRelease = hfReleaseFacts(model, tags);
      ranked.push({
        id,
        trendingScore:
          typeof model.trendingScore === "number" ? model.trendingScore : 0,
        item: {
          externalId: id,
          url,
          title: `${modelName} by ${org} is trending on Hugging Face`,
          summary: `${org} published ${id} on Hugging Face${facts.length ? ` (${facts.join(", ")})` : ""}.`,
          publishedAt,
          sources: [
            { kind: "source", url, postedAt: Math.floor(publishedAt / 1000) },
          ],
          ...(modelRelease ? { modelRelease } : {}),
        },
      });
    }
    ranked.sort(
      (a, b) =>
        b.trendingScore - a.trendingScore ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
    return rotatingWindow(
      ranked.map((row) => row.item),
      configuredMaxItems(config),
      nowMs
    );
  },
};
