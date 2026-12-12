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

/** Techmeme ends a headline with its outlet when no reporter is named:
 *  "... Intelligence Index (Artificial Analysis)", "... director (Reuters)".
 *  The outlet already shows in the meta line. Capitalised words only, so
 *  "(again)" and "(iOS 27 beta 3)" stay, and only on Techmeme links. */
const OUTLET_CREDIT_RE =
  /\s*\(\s*\p{Lu}[\p{L}.&'’]*(?:\s+\p{Lu}[\p{L}.&'’]*){0,3}\s*\)\s*$/u;

function cleanItemTitle(item: FetchedItem): string {
  const title = cleanTitle(item.title) || item.title;
  if (!item.url.includes("techmeme.com/")) return title;
  return title.replace(OUTLET_CREDIT_RE, "").trim() || title;
}

/** Feeds escape headlines once more than XML needs (`&#039;`, `&amp;`) and
 *  wire services prefix them with "UPDATE:". Every adapter's output goes
 *  through here so stored titles and summaries are plain text, without
 *  feed chrome such as "← Back to live feed · 1 stories across 1 day". The URL, and
 *  with it the item id, is untouched. */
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

/** `rss` applies its own flood gate; the aggregator adapters read no config
 *  for it, so the shared `maxItems` / `keywordFilter` gate wraps them here.
 *  `hfpapers` and `hftrending` are not wrapped: they cap by upvotes and
 *  trending score, and this gate re-sorts by date. */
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
