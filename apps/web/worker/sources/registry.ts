import {
  cleanTitle,
  decodeHtmlEntitiesOnce,
} from "../../src/lib/plain-text.js";
import { stripSourceBoilerplate } from "../translation-terms.js";
import { anthropicAdapter } from "./anthropic.js";
import { isEventPromo } from "./event-promo.js";
import { githubReleasesAdapter } from "./githubreleases.js";
import { hfModelsAdapter } from "./hfmodels.js";
import { hfPapersAdapter } from "./hfpapers.js";
import { hfTrendingAdapter } from "./hftrending.js";
import { hnAdapter } from "./hn.js";
import { huggingNewsAdapter } from "./huggingnews.js";
import { lobstersAdapter } from "./lobsters.js";
import { marketBriefAdapter } from "./marketbrief.js";
import { openRouterAdapter } from "./openrouter.js";
import { applyFloodGate, rssAdapter } from "./rss.js";
import type { FetchedItem, SourceAdapter } from "./types.js";
import { xaiAdapter } from "./xai.js";

export function normalizeFetchedItem(item: FetchedItem): FetchedItem {
  return {
    ...item,
    title: cleanTitle(item.title) || item.title,
    ...(item.summary !== undefined
      ? {
          summary: stripSourceBoilerplate(
            decodeHtmlEntitiesOnce(item.summary)
          ).trim(),
        }
      : {}),
  };
}

function normalized(adapter: SourceAdapter): SourceAdapter {
  return {
    type: adapter.type,
    async fetchItems(config, sinceEpochSec, secrets) {
      const items = await adapter.fetchItems(config, sinceEpochSec, secrets);
      return items
        .map(normalizeFetchedItem)
        .filter((item) => !isEventPromo(item));
    },
  };
}

function floodGated(adapter: SourceAdapter): SourceAdapter {
  return {
    type: adapter.type,
    async fetchItems(config, sinceEpochSec, secrets) {
      const items = await adapter.fetchItems(config, sinceEpochSec, secrets);
      return applyFloodGate(items, config);
    },
  };
}

export const adapters: Record<string, SourceAdapter> = {
  hn: normalized(hnAdapter),
  huggingnews: normalized(floodGated(huggingNewsAdapter)),
  lobsters: normalized(lobstersAdapter),
  rss: normalized(rssAdapter),
  anthropic: normalized(anthropicAdapter),
  marketbrief: normalized(floodGated(marketBriefAdapter)),
  xai: normalized(xaiAdapter),
  githubreleases: normalized(floodGated(githubReleasesAdapter)),
  hfpapers: normalized(hfPapersAdapter),
  hfmodels: normalized(floodGated(hfModelsAdapter)),
  hftrending: normalized(hfTrendingAdapter),
  openrouter: normalized(floodGated(openRouterAdapter)),
};
