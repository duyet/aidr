/**
 * The unified changelog at /changelog: one timeline for the website, the
 * models and ranking, the API and MCP server, the CLI, the iPhone app, the
 * Chrome extension and the email, Telegram and Facebook posts. Entries are
 * assembled in ./entries.ts from the release pages, the hand-written notes
 * and the generated release-please entries.
 *
 * The changelog is English only, whatever ?lang says (owner decision). This
 * is the one exception to the rule that English and Vietnamese never fall
 * back to each other. The sources stay bilingual for /release, and
 * ./entries.ts takes their English.
 */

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

/** One line under an entry. */
export interface ChangelogItem {
  stage: ChangelogStage;
  en: string;
}

/** A screenshot of the change. */
export interface ChangelogImage {
  src: string;
  width: number;
  height: number;
  alt: string;
}

export interface ChangelogEntry {
  /** URL fragment, unique on the page: /changelog#ios-0.1.28. */
  id: string;
  /** YYYY-MM-DD, or YYYY-MM for notes that only record the month. */
  date: string;
  product: ChangelogProduct;
  stage: ChangelogStage;
  title: string;
  /** Empty when the items say it all. */
  text: string;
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
