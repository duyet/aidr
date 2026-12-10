/**
 * The unified changelog at /changelog: one timeline for the website, the
 * models and ranking, the API and MCP server, the CLI, the iPhone app, the
 * Chrome extension and the email, Telegram and Facebook posts. Entries are
 * assembled in ./entries.ts from the release pages, the hand-written notes
 * and the generated release-please entries. Every reader-facing string is
 * bilingual; Vietnamese never falls back to English.
 */
import type { Bilingual } from "../releases/types";

export const CHANGELOG_PRODUCTS = [
  "website",
  "models",
  "api",
  "cli",
  "ios",
  "extension",
  "channels",
] as const;
export type ChangelogProduct = (typeof CHANGELOG_PRODUCTS)[number];

export const CHANGELOG_STAGES = ["new", "improved", "fixed"] as const;
export type ChangelogStage = (typeof CHANGELOG_STAGES)[number];

/** One line under an entry. A generated line has no vi until someone
 * writes it, and the Vietnamese page leaves that line out. */
export interface ChangelogItem {
  stage: ChangelogStage;
  en: string;
  vi?: string;
}

/** A screenshot of the change. vi is the Vietnamese capture of the same
 * screen; a picture with no vi file is not shown on the Vietnamese page
 * unless it is language neutral (neutral: true). */
export interface ChangelogImage {
  en: string;
  vi?: string;
  neutral?: boolean;
  width: number;
  height: number;
  alt: Bilingual;
}

export interface ChangelogEntry {
  /** URL fragment, unique on the page: /changelog#ios-0.1.28. */
  id: string;
  /** YYYY-MM-DD, or YYYY-MM for notes that only record the month. */
  date: string;
  product: ChangelogProduct;
  stage: ChangelogStage;
  title: Bilingual;
  text: Bilingual;
  items: ChangelogItem[];
  images: ChangelogImage[];
  version?: string;
  /** Site path with more detail, such as the release page. */
  href?: string;
  /** Topic keys from ./taxonomy.ts. */
  topics: string[];
  /** Model ids named in the entry. */
  models: string[];
}

/** What scripts/changelog-generate.ts writes to
 * src/content/changelog/generated.json. */
export interface GeneratedEntry {
  id: string;
  date: string;
  product: ChangelogProduct;
  version: string;
  /** release-please component the entry came from. */
  component: string;
  items: ChangelogItem[];
}
