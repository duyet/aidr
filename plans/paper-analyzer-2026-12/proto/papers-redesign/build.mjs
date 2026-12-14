// Builds the papers redesign prototypes from data.json: node build.mjs
// Each direction renders static HTML at build time, so every page opens from file:// with no network.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { page } from "./src/kit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, "data.json"), "utf8"));
const base = readFileSync(join(here, "src/base.css"), "utf8");
const only = process.argv.slice(2);
for (const name of ["a", "b", "c", "viz"]) {
  if (only.length && !only.includes(name)) continue;
  const { render } = await import("./src/" + name + ".mjs");
  const out = render(data);
  mkdirSync(join(here, name), { recursive: true });
  writeFileSync(join(here, name, "index.html"), page({ ...out, base }));
  console.log("wrote", name + "/index.html");
}
writeFileSync(join(here, "index.html"), '<!doctype html><meta charset="utf-8"><title>Papers redesign prototypes</title><style>body{font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px}a{color:#8f4300}</style><h1>Papers redesign: pick one</h1><ul><li><a href="a/index.html">A. Front page</a>: a daily paper with a hero pick, its deck and the trending list.</li><li><a href="b/index.html">B. Visual first</a>: every paper leads with its diagram and opens into slides and flash cards.</li><li><a href="c/index.html">C. Research radar</a>: a ranked trend list with score parts, sources and a technique filter.</li><li><a href="viz/index.html">Viz gallery</a>: ten kinds of figure drawn from real paper data.</li></ul><p>Built by <code>node build.mjs</code> from <code>data.json</code>. Screenshots are in <code>shots/</code>.</p>');
