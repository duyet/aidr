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

export interface ChangelogItem {
  stage: ChangelogStage;
  en: string;
}

export interface ChangelogImage {
  src: string;
  width: number;
  height: number;
  alt: string;
}

export interface ChangelogEntry {
  id: string;
  date: string;
  product: ChangelogProduct;
  stage: ChangelogStage;
  title: string;
  text: string;
  items: ChangelogItem[];
  images: ChangelogImage[];
  version?: string;
  href?: string;
  topics: string[];
  models: string[];
}

export interface GeneratedEntry {
  id: string;
  date: string;
  product: ChangelogProduct;
  version: string;
  component: string;
  items: ChangelogItem[];
}
