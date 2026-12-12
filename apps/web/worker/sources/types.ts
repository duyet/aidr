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
  imageUrl?: string;
  sourceLang?: SourceLanguage;
  media?: MediaCandidate[];
  mediaManifest?: MediaManifest;
  modelRelease?: ModelReleaseFacts;
}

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
