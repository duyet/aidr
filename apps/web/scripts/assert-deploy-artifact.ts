#!/usr/bin/env tsx
import { statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readBuildAssets, uncarriableAssets } from "../src/lib/deploy-assets";
import { devBuildMessage, devClerkSkipFiles } from "../src/lib/dev-build-guard";
import { STORY_OG_FONT_SOURCES } from "../src/lib/og-fonts";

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
}

console.log("Deploy artifact assertion passed");
