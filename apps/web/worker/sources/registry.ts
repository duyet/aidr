import {
  cleanTitle,
  decodeHtmlEntitiesOnce,
} from "../../src/lib/plain-text.js";
import { stripSourceBoilerplate } from "../translation-terms.js";
import { anthropicAdapter } from "./anthropic.js";
import { bflAdapter } from "./bfl.js";
import { deepseekAdapter } from "./deepseek.js";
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
import { thinkingMachinesAdapter } from "./thinkingmachines.js";
import type { FetchedItem, SourceAdapter } from "./types.js";
import { xaiAdapter } from "./xai.js";

const OUTLET_CREDIT_RE =
  /\s*\(\s*\p{Lu}[\p{L}.&'’]*(?:\s+\p{Lu}[\p{L}.&'’]*){0,3}\s*\)\s*$/u;

function cleanItemTitle(item: FetchedItem): string {
  const title = cleanTitle(item.title) || item.title;
  if (!item.url.includes("techmeme.com/")) return title;
  return title.replace(OUTLET_CREDIT_RE, "").trim() || title;
}

export function normalizeFetchedItem(item: FetchedItem): FetchedItem {
  return {
    ...item,
    title: cleanItemTitle(item),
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
  deepseek: normalized(floodGated(deepseekAdapter)),
  thinkingmachines: normalized(floodGated(thinkingMachinesAdapter)),
  bfl: normalized(floodGated(bflAdapter)),
};
