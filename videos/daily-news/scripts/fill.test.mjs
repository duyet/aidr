// The daily render once tripled (36 to 110 min, #962) because a CSS blur() was repainted on every 4K frame.
// These tests keep a paint filter out of the pages and keep the baked fill wired to the page.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fillOf, missingFills } from "./fill.mjs";

const HERE = import.meta.dirname;
const sources = [
  join(HERE, "../template/style.css"),
  join(HERE, "../template/motion.js"),
  join(HERE, "build.mjs"),
  join(HERE, "../../releases/scripts/scenes.mjs"),
  ...readdirSync(join(HERE, "looks")).map((f) => join(HERE, "looks", f)),
];

test("no page CSS or motion uses a paint filter: software Chrome repaints it on every 4K frame", () => {
  for (const f of sources) {
    const hit = readFileSync(f, "utf8").match(
      /(?<![\w-])(?:backdrop-)?filter\s*:\s*[^;}]*\b(?:blur|drop-shadow)\(|\.style\.filter\s*=|filter:\s*["'`]?[^;"'`]*blur\(/
    );
    assert.equal(
      hit,
      null,
      `${f}: ${hit?.[0]}; bake it instead (scripts/fill.mjs)`
    );
  }
});

test("the fill path depends on the image path alone", () => {
  assert.equal(fillOf("assets/story-1.png"), "assets/fill/story-1.png.jpg");
  assert.notEqual(fillOf("assets/a.png"), fillOf("assets/a.jpg"));
});

test("a page that references a fill nobody baked is reported", () => {
  const dir = mkdtempSync(join(tmpdir(), "fill-"));
  try {
    writeFileSync(
      join(dir, "index.html"),
      '<div style="background-image:url(&quot;assets/fill/a.png.jpg&quot;)"></div><div style="background-image:url(&quot;assets/fill/b.png.jpg&quot;)"></div>'
    );
    mkdirSync(join(dir, "assets/fill"), { recursive: true });
    writeFileSync(join(dir, "assets/fill/a.png.jpg"), "x");
    assert.deepEqual(missingFills(dir), ["assets/fill/b.png.jpg"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
