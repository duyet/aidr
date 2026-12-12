// Output snapshot: the registry must keep building the same pages for the same inputs. Each committed edition
// is built in a scratch root (no voice, no audio) and every page's sha256 is compared with looks.snapshot.json.
// A change that is meant to alter the render refreshes it: UPDATE_SNAPSHOT=1 node --test scripts/looks-snapshot.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import { ROOT, runBuild, scratchRoot } from "./scratch-root.mjs";

const SNAPSHOT = join(import.meta.dirname, "looks.snapshot.json");
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const cleanups = [];
after(() => {
  for (const c of cleanups) c();
});

function pageHashes(date) {
  const { dn, cleanup } = scratchRoot();
  cleanups.push(cleanup);
  const src = join(ROOT, "editions", date);
  const dst = join(dn, "editions", date);
  mkdirSync(join(dst, "assets"), { recursive: true });
  const script = read(join(src, "script.json"));
  const edition = read(join(src, "edition.json"));
  writeFileSync(join(dst, "script.json"), JSON.stringify(script));
  writeFileSync(join(dst, "edition.json"), JSON.stringify(edition));
  // Assets are not committed, and build drops an image whose file is missing: stand in an empty file for each.
  for (const f of new Set([
    ...script.stories.flatMap((s) => s.images ?? []),
    ...edition.stories.flatMap((s) => s.images.map((im) => im.local)),
  ]))
    writeFileSync(join(dst, f), "");
  const run = runBuild(dn, [date, "--no-voice", "--no-audio"]);
  assert.equal(run.status, 0, run.stderr);
  const out = join(dst, "out");
  return Object.fromEntries(
    readdirSync(out)
      .sort()
      .map((name) => [
        name,
        createHash("sha256")
          .update(readFileSync(join(out, name, "index.html")))
          .digest("hex"),
      ])
  );
}

test("every committed edition builds the same pages as the snapshot", () => {
  const dates = readdirSync(join(ROOT, "editions")).sort();
  const actual = Object.fromEntries(dates.map((d) => [d, pageHashes(d)]));
  if (process.env.UPDATE_SNAPSHOT) {
    writeFileSync(SNAPSHOT, `${JSON.stringify(actual, null, 2)}\n`);
    return;
  }
  assert.deepEqual(
    actual,
    read(SNAPSHOT),
    "a page changed: if the render change is intended, refresh with UPDATE_SNAPSHOT=1"
  );
});
