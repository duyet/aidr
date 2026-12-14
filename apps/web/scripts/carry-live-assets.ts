#!/usr/bin/env tsx
/**
 * Runs between the build's checks and `wrangler deploy`. Copies the live
 * site's still-retained `/assets/*` files into `dist/client/assets` and writes
 * the merged `dist/client/asset-history.json`, so cached HTML from earlier
 * builds keeps loading its chunks after this deploy (see
 * src/lib/deploy-assets.ts).
 *
 * Usage: tsx scripts/carry-live-assets.ts [--base https://aidr.today]
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSET_HISTORY_PATH,
  carryLiveAssets,
  readBuildAssets,
  writeCarriedAsset,
} from "../src/lib/deploy-assets";
import {
  pagesWithAssets,
  parseStaticManifest,
  pinnedAssets,
  STATIC_MANIFEST_PATH,
  type StaticPageEntry,
  serializeStaticManifest,
  staticStoryFile,
} from "../src/lib/static-pages";

const DEFAULT_BASE = "https://aidr.today";

const clientRoot = resolve(
  fileURLToPath(new URL("..", import.meta.url)),
  "dist/client"
);

function parseBase(argv: string[]): string {
  const i = argv.indexOf("--base");
  return (i !== -1 && argv[i + 1] ? argv[i + 1] : DEFAULT_BASE).replace(
    /\/$/,
    ""
  );
}

const manifestPath = join(clientRoot, STATIC_MANIFEST_PATH);

function staticManifest() {
  if (!existsSync(manifestPath)) return { render: null, pages: [] };
  return parseStaticManifest(JSON.parse(readFileSync(manifestPath, "utf8")));
}

function dropPagesMissingAssets(
  pages: StaticPageEntry[],
  render: string
): number {
  const { ship, missing } = pagesWithAssets(pages, (asset) =>
    existsSync(join(clientRoot, asset))
  );
  if (missing.length === 0) return 0;
  for (const page of missing) {
    rmSync(join(clientRoot, staticStoryFile(page)), { force: true });
  }
  writeFileSync(manifestPath, serializeStaticManifest(ship, render));
  return missing.length;
}

async function main() {
  const base = parseBase(process.argv.slice(2));
  const { render, pages } = staticManifest();
  const pinned = pinnedAssets(pages);
  const result = await carryLiveAssets({
    base,
    built: readBuildAssets(clientRoot),
    pinned,
    now: Date.now(),
    save: (path, bytes) => writeCarriedAsset(clientRoot, path, bytes),
    warn: (message) =>
      console.log(
        process.env.GITHUB_ACTIONS === "true"
          ? `::warning::${message}`
          : `WARNING ${message}`
      ),
  });

  writeFileSync(
    join(clientRoot, ASSET_HISTORY_PATH),
    `${JSON.stringify(result.history)}\n`
  );
  console.log(
    `Carried ${result.carried}/${result.attempted} earlier asset(s) from ${base}, ${pinned.length} pinned by static pages; history lists ${result.history.built.length} built and ${Object.keys(result.history.retired).length} retired`
  );
  const unpinned = render ? dropPagesMissingAssets(pages, render) : 0;
  if (unpinned > 0) {
    console.log(
      `${process.env.GITHUB_ACTIONS === "true" ? "::warning::" : "WARNING "}${unpinned} static page(s) dropped: a chunk they load was not carried`
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
