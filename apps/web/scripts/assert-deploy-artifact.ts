#!/usr/bin/env tsx
/**
 * Verify the artifact `wrangler deploy` actually uploads.
 *
 * Three things, each of which fails silently or only on master otherwise:
 *
 * 1. `dist/server/wrangler.json` must exist. `wrangler deploy` reads this exact
 *    file, so a build that "succeeded" without it fails at the deploy step.
 *
 * 2. The story OG fonts must be present under `dist/client/fonts/`. The card
 *    route reads them through the `ASSETS` binding at the paths in
 *    `src/lib/og-fonts.ts`; if they never reach the artifact, satori gets an
 *    empty font list, fetches a fallback face over the network mid-render, and
 *    Vietnamese headlines come back in two typefaces. `og-fonts.test.ts` reads
 *    the source tree, so it stays green either way — this is the only gate that
 *    covers the copy into the artifact.
 *
 * 3. Every `dist/client/assets` entry must be a flat file name the deploy's
 *    carry step can publish (`readBuildAssets` in `src/lib/deploy-assets.ts`).
 *    The carry runs only on the master deploy, so without this a new
 *    build-output name passes the PR and then fails the deploy. An extension
 *    the carry refuses (`MEDIA_TYPES`, e.g. `.map`, `.wasm`) fails here too,
 *    since the carry would silently drop that file after deploy.
 *
 * 4. With `--require-production-build` (the deploy and the PR gate),
 *    `dist/server` must not carry the dev-only Clerk skip from `src/start.ts`.
 *    Vite fixes `import.meta.env.DEV` from NODE_ENV at build time, so a build
 *    from a shell exporting NODE_ENV=development or test would ship the skip.
 *
 * 5. With `--require-production-build`, `dist/server` must carry the build's
 *    story render version (`scripts/story-render-version.ts`, defined by
 *    vite.config.ts). Without it the Worker stamps no story page, the capture
 *    in `scripts/static-pages.ts` rejects every page, and the HTML cache keys
 *    stay version-less so a settled story survives a story page change.
 *
 * Runs in `validate:deploy-artifact`, so it is the same check locally and in
 * CI, after the same build. The deploy runs it again after its own build.
 */
import { statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readBuildAssets, uncarriableAssets } from "../src/lib/deploy-assets";
import {
  devBuildMessage,
  devClerkSkipFiles,
  filesWithText,
} from "../src/lib/dev-build-guard";
import { STORY_OG_FONT_SOURCES } from "../src/lib/og-fonts";
import { storyRenderVersion } from "./story-render-version";

const webRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const clientRoot = join(webRoot, "dist/client");

function fail(message: string): never {
  throw new Error(`Deploy artifact assertion failed: ${message}`);
}

function nonEmpty(path: string): boolean {
  try {
    return statSync(path).size > 0;
  } catch {
    return false;
  }
}

const generatedConfig = join(webRoot, "dist/server/wrangler.json");
if (!nonEmpty(generatedConfig)) {
  fail(
    "dist/server/wrangler.json is missing or empty; wrangler deploy would fail"
  );
}
console.log(
  `Verified ${statSync(generatedConfig).size} bytes in dist/server/wrangler.json`
);

for (const [weight, path] of Object.entries(STORY_OG_FONT_SOURCES)) {
  const built = join(clientRoot, path);
  if (!nonEmpty(built)) {
    fail(
      `${path} (wght ${weight}) is missing or empty in dist/client. The OG card ` +
        `route reads it through the ASSETS binding; without it satori falls back to ` +
        `a network font and Vietnamese headlines render in two typefaces.`
    );
  }
  console.log(`Verified ${statSync(built).size} bytes in dist/client${path}`);
}

try {
  const assets = readBuildAssets(clientRoot);
  const refused = uncarriableAssets(assets);
  if (refused.length > 0) {
    throw new Error(
      `the build emits asset(s) whose extension the deploy carry refuses and would drop: ${refused.join(", ")}. Add the type to MEDIA_TYPES in src/lib/deploy-assets.ts, or stop emitting it.`
    );
  }
  console.log(
    `Verified ${assets.length} carry-safe names in dist/client/assets`
  );
} catch (e) {
  fail((e as Error).message);
}

if (process.argv.includes("--require-production-build")) {
  const devFiles = devClerkSkipFiles(join(webRoot, "dist/server"));
  if (devFiles.length > 0) {
    fail(devBuildMessage(devFiles.map((file) => relative(webRoot, file))));
  }
  console.log("Verified dist/server has no dev-only Clerk skip");
  const render = storyRenderVersion();
  if (filesWithText(join(webRoot, "dist/server"), render).length === 0) {
    fail(
      `dist/server does not carry the story render version ${render}. vite.config.ts must define import.meta.env.VITE_AIDR_STORY_RENDER from scripts/story-render-version.ts.`
    );
  }
  console.log(`Verified dist/server carries story render version ${render}`);
}

console.log("Deploy artifact assertion passed");
