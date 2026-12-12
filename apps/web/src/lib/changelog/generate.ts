import type {
  ChangelogItem,
  ChangelogProduct,
  ChangelogStage,
  GeneratedEntry,
} from "./types";

export type Component = "web" | "ios" | "extension" | "email";

export interface ParsedItem {
  section: string;
  scope: string | null;
  subject: string;
}

export interface ParsedRelease {
  version: string;
  date: string;
  items: ParsedItem[];
}

const RELEASE_HEADING =
  /^##\s+\[?(\d+\.\d+\.\d+)\]?(?:\([^)]*\))?\s+\((\d{4}-\d{2}-\d{2})\)/;
const SECTION_HEADING = /^###\s+(.*)$/;
const ITEM = /^\*\s+(?:\*\*([^*]+):\*\*\s+)?(.*)$/;

export function parseReleasePleaseChangelog(markdown: string): ParsedRelease[] {
  const releases: ParsedRelease[] = [];
  let section = "";
  for (const line of markdown.split("\n")) {
    const release = line.match(RELEASE_HEADING);
    if (release) {
      releases.push({ version: release[1], date: release[2], items: [] });
      section = "";
      continue;
    }
    const heading = line.match(SECTION_HEADING);
    if (heading) {
      section = heading[1];
      continue;
    }
    const item = line.match(ITEM);
    const current = releases.at(-1);
    if (item && current) {
      current.items.push({
        section,
        scope: item[1] ?? null,
        subject: item[2],
      });
    }
  }
  return releases;
}

export function stageOfSection(section: string): ChangelogStage | null {
  if (/feature/i.test(section)) return "new";
  if (/bug fix/i.test(section)) return "fixed";
  if (/performance/i.test(section)) return "improved";
  return null;
}

const WEB_SCOPE_PRODUCT: Record<string, ChangelogProduct> = {
  api: "api",
  mcp: "api",
  cli: "cli",
};

export function productOf(
  component: Component,
  scope: string | null
): ChangelogProduct | null {
  const s = scope ?? "";
  if (INTERNAL_SCOPES.has(s)) return null;
  if (component === "ios") return s === "web" ? null : "ios";
  if (component === "extension") return s === "web" ? null : "extension";
  if (component === "email") return "channels";
  return WEB_SCOPE_PRODUCT[s] ?? null;
}

const INTERNAL_SCOPES = new Set([
  "ci",
  "deps",
  "loop",
  "skills",
  "qa",
  "verify-aidr",
  "test",
  "lint",
  "health",
  "usage",
  "release",
]);

const INTERNAL_SUBJECT =
  /\b(ci|lint|linter|tests?|unit tests?|ui tests?|workflow|runner|fastlane|xcode|xcodegen|signing|provisioning|certificate|typecheck|type-check|biome|refactor|migration|wrangler|d1|sentry|bugsink|release-please|dependenc(?:y|ies)|bump|secret|env var|readme|docs?|simulator|snapshot test|app store|listing|store-assets|fixture|preflight|compiles?|assertion|journey|design tokens|skills|pings|concurrency|main actor|testflight upload|build number|artifact|script)\b/i;

const NAMES_WITH_INNER_CAPITAL =
  /\b(iPhone|iPad|iOS|TestFlight|YouTube|GitHub|PostHog|WebP|DeepSeek|OpenAI|ChatGPT|JavaScript|AnyRouter)\b/g;

const CODE_TOKEN =
  /[a-z][A-Z]|[A-Z]{2,}[a-z]{2,}|\/[a-z]+\/[a-z]|\?[a-z]+=|(?:^|\s)-[A-Za-z_]{2,}/;

export function isReaderFacing(subject: string): boolean {
  if (INTERNAL_SUBJECT.test(subject)) return false;
  return !CODE_TOKEN.test(subject.replace(NAMES_WITH_INNER_CAPITAL, ""));
}

export function readerWording(subject: string): string {
  let s = subject
    .replace(/(?:\s*\(\[[^\]]*\]\([^)]*\)\))+\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\s*\(#\d+\)/g, "")
    .replace(/\*\*/g, "")
    .replace(/`/g, "")
    .trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

export function entryId(
  component: Component,
  product: ChangelogProduct,
  version: string
): string {
  return component === "web"
    ? `${product}-web-${version}`
    : `${product}-${version}`;
}

export function generateEntries(
  component: Component,
  markdown: string
): GeneratedEntry[] {
  const entries: GeneratedEntry[] = [];
  for (const release of parseReleasePleaseChangelog(markdown)) {
    const byProduct = new Map<ChangelogProduct, ChangelogItem[]>();
    for (const item of release.items) {
      const stage = stageOfSection(item.section);
      const product = productOf(component, item.scope);
      const en = readerWording(item.subject);
      if (!stage || !product || !isReaderFacing(en)) continue;
      const items = byProduct.get(product) ?? [];
      items.push({ stage, en });
      byProduct.set(product, items);
    }
    for (const [product, items] of byProduct) {
      entries.push({
        id: entryId(component, product, release.version),
        date: release.date,
        product,
        version: release.version,
        component,
        items,
      });
    }
  }
  return entries;
}

export function sortGenerated(entries: GeneratedEntry[]): GeneratedEntry[] {
  return [...entries].sort(
    (a, b) => b.date.localeCompare(a.date) || compareVersionIds(b, a)
  );
}

function compareVersionIds(a: GeneratedEntry, b: GeneratedEntry): number {
  if (a.component !== b.component) return a.id.localeCompare(b.id);
  const pa = a.version.split(".").map(Number);
  const pb = b.version.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return a.id.localeCompare(b.id);
}
