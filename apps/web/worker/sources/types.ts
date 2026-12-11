import type { MediaCandidate, MediaManifest } from "../media.js";
import type { ModelReleaseFacts } from "../model-releases/facts.js";

export type SourceLanguage = "en" | "vi";

export interface FetchedItemSource {
  kind: "source" | "support" | "discussion";
  author?: string;
  postedAt?: number;
  quote?: string;
  url?: string;
}

export interface FetchedItem {
  externalId?: string;
  url: string;
  title: string;
  summary?: string;
  publishedAt: number;
  points?: number;
  comments?: number;
  sources?: FetchedItemSource[];
  /** Legacy single-image field retained for existing adapters and rows. */
  imageUrl?: string;
  /** Explicit source language metadata; never inferred by the QA path. */
  sourceLang?: SourceLanguage;
  /** Untrusted candidates emitted by source metadata, before normalization. */
  media?: MediaCandidate[];
  /** Normalized, bounded manifest used by the ingest write path. */
  mediaManifest?: MediaManifest;
  /** The model this item announces, as its listing API states it. Only
   *  the model-listing adapters set it; ingest stores it in
   *  `model_releases`, not on the item. */
  modelRelease?: ModelReleaseFacts;
}

/** Worker secrets an adapter may need. Kept out of `config`, which is
 *  stored in D1 and served by `/api/system/sources`. */
export interface SourceSecrets {
  githubToken?: string;
}

export interface SourceAdapter {
  type: string;
  fetchItems(
    config: Record<string, unknown>,
    sinceEpochSec: number,
    secrets?: SourceSecrets
  ): Promise<FetchedItem[]>;
}
