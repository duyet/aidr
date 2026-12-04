// The release film draws the registry's poster and statement scenes (videos/releases/scripts/scenes.mjs).
// The film build shells out to ffmpeg for sound; a stub stands in, so the pages are checked without audio or a render.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { test } from "node:test";
import { LAYOUTS } from "./looks/layout.mjs";

const RELEASES = join(import.meta.dirname, "../../releases");
const { SCENE_LAYOUTS, sceneLayout, windowFor } = await import(
  join(RELEASES, "scripts/scenes.mjs")
);

const scene = (id, extra = {}) => ({
  id,
  shot: id,
  url: `aidr.today/${id}`,
  label: `Label ${id}`,
  title: `Title of ${id}`,
  mark: "Title",
  to: { x: 0.1, y: 0.1, w: 0.6 },
  rows: [
    ["Row", "one"],
    ["Row", "two"],
  ],
  ...extra,
});

/** Builds a scratch film of the given scenes; returns the run and both pages. */
function buildFilm(scenes, { pngs = scenes.map((s) => s.shot) } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "release-scenes-"));
  try {
    const bin = join(tmp, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "ffmpeg"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, "ffmpeg"), 0o755);
    const film = join(tmp, "v9.9.9");
    mkdirSync(join(film, "capture"), { recursive: true });
    const png = Buffer.alloc(32);
    png.writeUInt32BE(2720, 16);
    png.writeUInt32BE(1700, 20);
    for (const shot of pngs)
      writeFileSync(join(film, "capture", `${shot}.png`), png);
    for (const f of ["hyperframes.json", "package.json"])
      writeFileSync(join(film, f), "{}");
    writeFileSync(
      join(film, "film.json"),
      JSON.stringify({
        version: "9.9.9",
        kicker: "Release",
        headline: "A test film",
        dates: "Dec 1 – 4, 2026",
        closing: "Done",
        stats: [["3", "things"]],
        also: "and more",
        scenes,
      })
    );
    const run = spawnSync(
      process.execPath,
      [join(RELEASES, "scripts/build.mjs"), relative(RELEASES, film)],
      {
        cwd: RELEASES,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      }
    );
    const page = (d) =>
      run.status === 0 ? readFileSync(join(d, "index.html"), "utf8") : "";
    return { run, wide: page(film), tall: page(`${film}-9x16`) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const section = (html, id) =>
  html.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0] ?? "";

test("every release scene layout is an id of the look registry", () => {
  const ids = LAYOUTS.map((l) => l.id);
  for (const id of Object.keys(SCENE_LAYOUTS).filter((l) => l !== "window"))
    assert.ok(ids.includes(id), `${id} is not in looks/layout.mjs`);
  assert.equal(sceneLayout(undefined, "x"), "window");
  assert.equal(sceneLayout("poster", "x"), "poster");
  assert.equal(sceneLayout("statement", "x"), "statement");
  assert.throws(
    () => sceneLayout("stat", "scenes[1]"),
    /scenes\[1\] layout "stat": unknown; use poster \| statement/
  );
  assert.throws(() => sceneLayout("nope", "x"), /unknown/);
});

test("the poster's capture window sits on the paper side of the panel", () => {
  const base = { left: 790, top: 150, w: 1010, h: 780, bar: 52 };
  assert.equal(windowFor("window", "16x9", base), base);
  const wide = windowFor("poster", "16x9", base);
  assert.ok(wide.left >= 860, "starts after the 860px panel");
  assert.ok(wide.left + wide.w <= 1920 - 40);
  const tall = windowFor("poster", "9x16", base);
  assert.ok(tall.top + tall.h + tall.bar < 920, "ends above the panel (y 920)");
});

test("a film with poster and statement scenes builds valid pages in both shapes", () => {
  const { run, wide, tall } = buildFilm(
    [
      scene("a"),
      scene("b", { layout: "poster" }),
      scene("c", { layout: "statement", shot: undefined }),
    ],
    { pngs: ["a", "b"] }
  );
  assert.equal(run.status, 0, run.stderr);
  for (const html of [wide, tall]) {
    assert.match(html, /<section id="s0" class="clip scene l-window"/);
    assert.match(html, /<section id="s1" class="clip scene l-poster"/);
    assert.match(html, /<section id="s2" class="clip scene l-statement"/);
    assert.equal(
      (html.match(/<div/g) ?? []).length,
      (html.match(/<\/div>/g) ?? []).length,
      "balanced divs"
    );
    assert.ok(
      section(html, "s1").includes('id="s1-panel"') &&
        section(html, "s1").includes('id="s1-win"')
    );
    const statement = section(html, "s2");
    assert.ok(
      statement.includes('id="s2-title"') &&
        !/class="win"|class="bloom"|<img/.test(statement),
      "no capture, no bloom"
    );
    assert.ok(
      !section(html, "s1").includes("bloom"),
      "a flat panel, no gradient"
    );
    const film = JSON.parse(html.match(/window\.__FILM = (.*);/)[1]);
    assert.deepEqual(
      film.scenes.map((s) => s.layout),
      ["window", "poster", "statement"]
    );
    assert.ok(film.scenes[1].to && !film.scenes[2].to);
    assert.doesNotMatch(
      html.match(/\.p-panel[\s\S]*?\.f-9x16 \.l-statement \.row \.v[^}]*}/)[0],
      /filter|shadow/
    );
  }
});

test("an unknown or unsupported scene layout, and a poster without its capture, fail the build", () => {
  for (const layout of ["nope", "split", "window"]) {
    const { run } = buildFilm([scene("a", { layout })]);
    assert.notEqual(run.status, 0, layout);
    assert.match(run.stderr, /layout ".+": unknown; use poster \| statement/);
  }
  const { run } = buildFilm([scene("a", { layout: "poster" })], { pngs: [] });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /missing .*a\.png; run with --capture/);
});
