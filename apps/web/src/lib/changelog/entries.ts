/**
 * Every changelog entry, newest first. Nothing is written here: the website
 * entries come from the release pages, the model and ranking entries from
 * content/releases/algorithm.ts, the notes from content/releases/earlier.ts,
 * and the iPhone, extension, API and email entries from the generated
 * release-please file. Screenshots are joined in from the manifest.
 */
import generated from "../../content/changelog/generated.json";
import screenshots from "../../content/changelog/screenshots.json";
import { ALGORITHM_ENTRIES } from "../../content/releases/algorithm";
import {
  EARLIER_ENTRIES,
  type EarlierEntry,
  EXTENSION_ENTRIES,
} from "../../content/releases/earlier";
import { RELEASES, releasePath } from "../releases/index";
import type { ChangeKind, Release, ReleaseImage } from "../releases/types";
import { type ScreenshotManifest, screenshotImages } from "./screenshots";
import {
  modelsOf,
  PRODUCT_LABEL,
  splitLead,
  stageOf,
  topicsOf,
} from "./taxonomy";
import type {
  ChangelogEntry,
  ChangelogImage,
  ChangelogItem,
  ChangelogProduct,
  ChangelogStage,
  GeneratedEntry,
} from "./types";

const MANIFEST = screenshots as ScreenshotManifest;

const KIND_STAGE: Record<ChangeKind, ChangelogStage> = {
  feature: "new",
  fix: "fixed",
  perf: "improved",
};

/** Release-page change scopes that are about the posts, not the site. */
const CHANNEL_SCOPES = new Set([
  "telegram",
  "mail",
  "facebook",
  "notify",
  "subscribe",
]);

type Draft = Omit<ChangelogEntry, "topics" | "models">;

function tagged(draft: Draft): ChangelogEntry {
  const english = [
    draft.title,
    draft.text,
    ...draft.items.map((item) => item.en),
  ].join(" ");
  return { ...draft, topics: topicsOf(english), models: modelsOf(english) };
}

function releaseImage(image: ReleaseImage): ChangelogImage {
  return {
    src: image.src,
    width: image.width,
    height: image.height,
    alt: image.alt.en,
  };
}

function websiteEntry(release: Release): Draft {
  const images = [
    ...(release.cover ? [release.cover] : []),
    ...release.highlights.flatMap((h) => (h.image ? [h.image] : [])),
  ]
    .filter((image, i, all) => all.findIndex((o) => o.src === image.src) === i)
    .map(releaseImage);
  return {
    id: `web-v${release.version}`,
    date: release.date,
    product: "website",
    stage: "new",
    title: release.title.en,
    text: release.intro.en,
    items: release.highlights.map((h) => ({
      stage: "new" as const,
      en: h.label.en,
    })),
    images: [
      ...images,
      ...screenshotImages(MANIFEST, "website", release.version),
    ],
    version: release.version,
    href: releasePath(release),
  };
}

function channelsEntry(release: Release): Draft | null {
  const items: ChangelogItem[] = release.changes
    .filter((change) => change.scope && CHANNEL_SCOPES.has(change.scope))
    .map((change) => ({
      stage: KIND_STAGE[change.kind],
      en: change.text.en,
    }));
  if (items.length === 0) return null;
  return {
    id: `channels-web-v${release.version}`,
    date: release.date,
    product: "channels",
    stage: stageOf(items),
    title: `Email, Telegram and Facebook in v${release.version}`,
    text: "",
    items,
    images: [],
    version: release.version,
    href: releasePath(release),
  };
}

function noteEntry(
  note: EarlierEntry,
  product: ChangelogProduct,
  stage: ChangelogStage,
  id: string
): Draft {
  const { title, rest } = splitLead(note.text.en);
  return {
    id,
    date: note.date,
    product,
    stage,
    title,
    text: rest,
    items: [],
    images: note.image ? [releaseImage(note.image)] : [],
  };
}

/** Notes have no id of their own. Numbering from the oldest keeps an id
 * stable when a newer note is added on top. */
function noteEntries(
  notes: EarlierEntry[],
  product: ChangelogProduct,
  stage: ChangelogStage,
  prefix: string
): Draft[] {
  return notes.map((note, i) =>
    noteEntry(note, product, stage, `${prefix}-${notes.length - i}`)
  );
}

const GENERATED_TITLE: Record<ChangelogProduct, string> = {
  ...PRODUCT_LABEL,
  api: "API and MCP",
  channels: "Email",
};

function generatedEntry(entry: GeneratedEntry): Draft {
  const name = GENERATED_TITLE[entry.product];
  const version =
    entry.component === "web"
      ? `, website ${entry.version}`
      : ` ${entry.version}`;
  return {
    id: entry.id,
    date: entry.date,
    product: entry.product,
    stage: stageOf(entry.items),
    title: name + version,
    text: "",
    items: entry.items,
    images: screenshotImages(MANIFEST, entry.product, entry.version),
    version: entry.version,
  };
}

/** A month-only date sorts after the days of its month. */
export function sortKey(date: string): string {
  return date.length === 7 ? `${date}-00` : date;
}

function build(): ChangelogEntry[] {
  const drafts: Draft[] = [
    ...RELEASES.map(websiteEntry),
    ...RELEASES.flatMap((release) => {
      const entry = channelsEntry(release);
      return entry ? [entry] : [];
    }),
    ...noteEntries(ALGORITHM_ENTRIES, "models", "improved", "models"),
    ...(generated as GeneratedEntry[]).map(generatedEntry),
    ...noteEntries(EXTENSION_ENTRIES, "extension", "new", "extension-note"),
    ...noteEntries(EARLIER_ENTRIES, "website", "new", "web-note"),
  ];
  return drafts
    .map(tagged)
    .map((entry, i) => ({ entry, i }))
    .sort(
      (a, b) =>
        sortKey(b.entry.date).localeCompare(sortKey(a.entry.date)) || a.i - b.i
    )
    .map(({ entry }) => entry);
}

export const CHANGELOG_ENTRIES: ChangelogEntry[] = build();
