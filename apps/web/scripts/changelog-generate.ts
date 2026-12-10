/**
 * Writes src/content/changelog/generated.json from the release-please
 * changelogs (apps/{web,ios,extension,email}/CHANGELOG.md). Deterministic,
 * no network and no model call; rules in src/lib/changelog/generate.ts.
 * Vietnamese lines already in the file are kept.
 *
 *   pnpm --filter @aidr/web changelog:generate            # write
 *   pnpm --filter @aidr/web changelog:generate --check    # exit 1 when stale
 *
 * In GitHub Actions it also sets ios_version / web_version to the newest
 * released version that has no screenshot folder yet (empty when it has).
 */
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import {
  type Component,
  carryTranslations,
  generateEntries,
  parseReleasePleaseChangelog,
  sortGenerated,
} from "../src/lib/changelog/generate";
import type { ScreenshotManifest } from "../src/lib/changelog/screenshots";
import type { GeneratedEntry } from "../src/lib/changelog/types";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const OUT = `${ROOT}apps/web/src/content/changelog/generated.json`;
const MANIFEST = `${ROOT}apps/web/src/content/changelog/screenshots.json`;
const COMPONENTS: Component[] = ["web", "ios", "extension", "email"];

function changelog(component: Component): string {
  return readFileSync(`${ROOT}apps/${component}/CHANGELOG.md`, "utf8");
}

function readJson<T>(path: string, fallback: T): T {
  return existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as T)
    : fallback;
}

const previous = readJson<GeneratedEntry[]>(OUT, []);
const next = sortGenerated(
  carryTranslations(
    previous,
    COMPONENTS.flatMap((component) =>
      generateEntries(component, changelog(component))
    )
  )
);
const text = `${JSON.stringify(next, null, 2)}\n`;

if (process.argv.includes("--check")) {
  if (existsSync(OUT) && readFileSync(OUT, "utf8") === text) {
    console.log("generated.json is up to date");
  } else {
    console.error("generated.json is stale: run changelog:generate");
    process.exit(1);
  }
} else {
  writeFileSync(OUT, text);
  const before = new Set(previous.map((entry) => entry.id));
  const added = next.filter((entry) => !before.has(entry.id));
  const untranslated = next
    .flatMap((entry) => entry.items)
    .filter((item) => !item.vi).length;
  console.log(
    next.length +
      " entries, " +
      added.length +
      " new: " +
      (added.map((entry) => entry.id).join(", ") || "none")
  );
  console.log(`${untranslated} lines have no Vietnamese yet`);
}

const output = process.env.GITHUB_OUTPUT;
if (output) {
  const manifest = readJson<ScreenshotManifest>(MANIFEST, {});
  const pending = (component: Component, product: string): string => {
    const version = parseReleasePleaseChangelog(changelog(component))[0]
      ?.version;
    return version && !manifest[`${product}@${version}`] ? version : "";
  };
  appendFileSync(
    output,
    "ios_version=" +
      pending("ios", "ios") +
      "\n" +
      "web_version=" +
      pending("web", "website") +
      "\n"
  );
}
