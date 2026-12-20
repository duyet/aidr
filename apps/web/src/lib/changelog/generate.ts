/**
 * Turns release-please changelogs (apps/<component>/CHANGELOG.md, written
 * from conventional commits) into changelog entries. Pure and deterministic:
 * the same files give the same entries, with no model call. The CLI is
 * scripts/changelog-generate.ts.
 *
 * Wording rules: features, fixes and speed work only; a line that is about
 * the build, the tests or another internal tool is left out; the scope,
 * commit hash and pull request number are cut; the line starts with a
 * capital and ends with a full stop. A release with a note in
 * content/releases/ios.ts takes the note's lines instead.
 */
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

/** Section heading to stage. Refactoring, styles, dependencies and anything
 * else are not reader-facing and give null. */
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

/**
 * Which product a line belongs to, or null to leave it out. The website's
 * own lines are left out because the release pages cover them by hand, and
 * so are ranking and model lines, which content/releases/algorithm.ts
 * covers. A web line in the iPhone or extension changelog is there only
 * because the commit touched both folders.
 */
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

/** Words that mark a line as being about how the product is built. */
const INTERNAL_SUBJECT =
  /\b(ci|lint|linter|(?<!taste\s)tests?|kit|workflow|runner|fastlane|xcode|xcodegen|signing|provisioning|certificate|typecheck|type-check|biome|refactor|migration|wrangler|d1|sentry|bugsink|release-please|dependenc(?:y|ies)|bump|secret|env var|readme|docs?|simulator|app store|listing|store-assets|fixture|preflight|compiles?|assertion|journey|design tokens|skills|pings|concurrency|main actor|testflight (?:upload|notes)|build number|artifact|script)\b/i;

/** Product names that look like code identifiers but are not. */
const NAMES_WITH_INNER_CAPITAL =
  /\b(iPhone|iPad|iOS|TestFlight|YouTube|GitHub|PostHog|WebP|DeepSeek|OpenAI|ChatGPT|JavaScript|AnyRouter)\b/g;

/** An identifier (hydrateDigest, RootHost, URLCache), a URL path or query,
 * or a command-line flag: the line is talking about code. */
const CODE_TOKEN =
  /[a-z][A-Z]|[A-Z]{2,}[a-z]{2,}|\/[a-z]+\/[a-z]|\?[a-z]+=|(?:^|\s)-[A-Za-z_]{2,}/;

export function isReaderFacing(subject: string): boolean {
  if (INTERNAL_SUBJECT.test(subject)) return false;
  return !CODE_TOKEN.test(subject.replace(NAMES_WITH_INNER_CAPITAL, ""));
}

/** Cuts the trailing "([#12](url)) ([abc1234](url))" links, a parenthetical
 * commit hash, a trailing ", refs #12" tail, bold marks, code ticks and
 * markdown links, then makes it a sentence. */
export function readerWording(subject: string): string {
  let s = subject
    .replace(
      /,?\s*\b(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?)\s+(?:\[#\d+\]\([^)]*\)|#\d+)(?:\s*,?\s*(?:\[#\d+\]\([^)]*\)|#\d+))*/gi,
      ""
    )
    .replace(
      /\s*\(\s*(?:\[[0-9a-f]{7,40}\]\([^)]*\)|[0-9a-f]{7,40})\s*\)/g,
      ""
    )
    .replace(/(?:\s*\(\[[^\]]*\]\([^)]*\)\))+\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/,\s*refs?\s+#\d+(?:\s*,\s*#\d+)*\s*$/i, "")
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

/** An iPhone release with a hand-written note shows the note's lines, the ones
 * written like its App Store "What's New", instead of the commit subjects. */
export function withIosNotes(
  entries: GeneratedEntry[],
  notes: Record<string, ChangelogItem[]>
): GeneratedEntry[] {
  return entries.map((entry) =>
    entry.component === "ios" && notes[entry.version]
      ? { ...entry, items: notes[entry.version] }
      : entry
  );
}

/** Newest first; within a day, by id, so the order never depends on which
 * changelog was read first. */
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
