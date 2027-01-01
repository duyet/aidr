#!/usr/bin/env node
/**
 * Client bundle budget: the JS and CSS a first visit to each tracked page
 * downloads before it can hydrate, gzip, from the production build.
 *
 *   pnpm --filter @aidr/web run build
 *   pnpm --filter @aidr/web run check:bundle-budget [-- --dist DIR]
 *
 * The file list is TanStack Start's own manifest in dist/server (root
 * preloads plus the route's preloads), which is exactly what the SSR HTML
 * modulepreloads. Code behind `import()` that the page does not preload
 * loads after hydration and is not counted.
 *
 * No browser and no server, so it runs in the validate gate. LCP, TBT, CLS,
 * request counts and SSR CPU come from scripts/perf-web.ts, which needs
 * Chrome and workerd and is run by hand.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET: Record<
  string,
  { route: string; js: number; files: number; css: number }
> = {
  // Home, the day page and Weeks share the brief rows and the lead picture, so
  // the bundler splits them into small files of their own. The bytes stay put.
  // The design tests (src/lib/ab.ts) and the weekly sign-up are shared the same
  // way. CSS went up 300 bytes on 2027-01-01 for the feed views (grid, list, mix),
  // and 800 more on 2027-01-02 for the home card that opens in place.
  home: { route: "/", js: 393_000, files: 83, css: 30_200 },
  story: { route: "/$slug", js: 380_500, files: 76, css: 30_200 },
  ios: { route: "/ios", js: 349_500, files: 63, css: 30_200 },
};

const i = process.argv.indexOf("--dist");
const dist =
  i === -1
    ? fileURLToPath(new URL("../dist", import.meta.url))
    : resolve(process.argv[i + 1]);
const serverAssets = join(dist, "server", "assets");
const manifestFile = readdirSync(serverAssets).find((f) =>
  f.startsWith("_tanstack-start-manifest")
);
if (!manifestFile)
  throw new Error("No TanStack Start manifest in dist/server: build first");
type Route = { preloads?: string[]; css?: string[] };
const { tsrStartManifest } = (await import(
  pathToFileURL(join(serverAssets, manifestFile)).href
)) as { tsrStartManifest: () => { routes: Record<string, Route> } };
const { routes } = tsrStartManifest();

const gzip = (url: string) =>
  gzipSync(readFileSync(join(dist, "client", url)), { level: 9 }).length;

let failed = false;
const report: Record<string, unknown> = {};
for (const [page, b] of Object.entries(BUDGET)) {
  const route = routes[b.route];
  if (!route)
    throw new Error(`${page}: route ${b.route} is not in the manifest`);
  const root = routes.__root__;
  const js = [
    ...new Set([...(root.preloads ?? []), ...(route.preloads ?? [])]),
  ];
  const css = [...new Set([...(root.css ?? []), ...(route.css ?? [])])];
  const jsGzip = js.reduce((n, f) => n + gzip(f), 0);
  const cssGzip = css.reduce((n, f) => n + gzip(f), 0);
  const over = jsGzip > b.js || js.length > b.files || cssGzip > b.css;
  if (over) failed = true;
  report[page] = {
    jsGzip: `${jsGzip} / ${b.js}`,
    jsFiles: `${js.length} / ${b.files}`,
    cssGzip: `${cssGzip} / ${b.css}`,
    ...(over ? { over: true } : {}),
  };
}

console.log(JSON.stringify(report, null, 2));
if (failed) {
  console.error(
    "Over the client bundle budget. Keep interaction-only code behind import(), or raise BUDGET with the reason in the commit."
  );
  process.exit(1);
}
