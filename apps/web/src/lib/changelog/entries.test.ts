/**
 * /changelog is assembled, not written: these checks keep it complete (every
 * release, every ranking note), linkable (unique anchors), and readable (every
 * entry has an English title).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ALGORITHM_ENTRIES } from "../../content/releases/algorithm";
import {
  EARLIER_ENTRIES,
  EXTENSION_ENTRIES,
} from "../../content/releases/earlier";
import { IOS_NOTES } from "../../content/releases/ios";
import { RELEASES } from "../releases/index";
import { CHANGELOG_ENTRIES, sortKey } from "./entries";
import { facets } from "./filter";
import { isReaderFacing, readerWording } from "./generate";
import { CHANGELOG_PRODUCTS } from "./types";

const PUBLIC = fileURLToPath(new URL("../../../public", import.meta.url));

describe("changelog entries", () => {
  it("gives every entry its own anchor", () => {
    const ids = CHANGELOG_ENTRIES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9.-]+$/);
  });

  it("lists entries newest first", () => {
    const keys = CHANGELOG_ENTRIES.map((e) => sortKey(e.date));
    expect(keys).toEqual([...keys].sort().reverse());
  });

  it("has every release page, ranking note and earlier note", () => {
    const ids = new Set(CHANGELOG_ENTRIES.map((e) => e.id));
    for (const release of RELEASES) {
      expect(ids.has(`web-v${release.version}`)).toBe(true);
    }
    const count = (product: string, prefix: string) =>
      CHANGELOG_ENTRIES.filter(
        (e) => e.product === product && e.id.startsWith(prefix)
      ).length;
    expect(count("models", "models-")).toBe(ALGORITHM_ENTRIES.length);
    expect(count("extension", "extension-note-")).toBe(
      EXTENSION_ENTRIES.length
    );
    expect(count("website", "web-note-")).toBe(EARLIER_ENTRIES.length);
  });

  it("links a website entry to its release page", () => {
    const entry = CHANGELOG_ENTRIES.find((e) => e.id === "web-v0.1.23");
    expect(entry?.href).toBe("/release/v0.1.23");
  });

  it("has a title for every entry", () => {
    for (const entry of CHANGELOG_ENTRIES) {
      expect(entry.title.trim(), entry.id).not.toBe("");
    }
  });

  it("reads in reader language", () => {
    const jargon = [
      /#\d{2,}/,
      /\b[0-9a-f]{7,40}\b(?<![0-9]{7,})/,
      /\b[\w-]+\.(?:tsx?|mjs|json|toml|sql|yml)\b/,
      /\p{Extended_Pictographic}/u,
      /^#{1,6}\s/m,
    ];
    const bad = CHANGELOG_ENTRIES.flatMap((entry) =>
      [entry.title, entry.text, ...entry.items.map((i) => i.en)].flatMap(
        (line) =>
          jargon.filter((re) => re.test(line)).map(() => `${entry.id}: ${line}`)
      )
    );
    expect(bad).toEqual([]);
  });

  it("shows an iPhone note's lines, in reader words, for its release", () => {
    const released = CHANGELOG_ENTRIES.filter((e) => e.id.startsWith("ios-"));
    const newest = released
      .map((e) => e.version ?? "0.0.0")
      .sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))
      .at(-1) as string;
    for (const [version, items] of Object.entries(IOS_NOTES)) {
      for (const { en } of items) {
        expect(isReaderFacing(en), en).toBe(true);
        expect(readerWording(en), en).toBe(en);
      }
      const entry = released.find((e) => e.version === version);
      if (!entry) {
        // A note written before the release-please PR merges waits for its
        // release; one for an older version is a typo.
        expect(
          version.localeCompare(newest, undefined, { numeric: true }),
          `no iPhone release ${version}`
        ).toBeGreaterThan(0);
        continue;
      }
      // Fails when generated.json is stale: run changelog:generate.
      expect(entry.items).toEqual(items);
    }
  });

  it("only names products that exist", () => {
    for (const entry of CHANGELOG_ENTRIES) {
      expect(CHANGELOG_PRODUCTS).toContain(entry.product);
    }
  });

  it("points every picture at a file that ships", () => {
    for (const entry of CHANGELOG_ENTRIES) {
      for (const image of entry.images) {
        expect(existsSync(PUBLIC + image.src), image.src).toBe(true);
      }
    }
  });

  it("offers every model in a wrangler.toml chain as a filter", () => {
    const toml = readFileSync(
      fileURLToPath(new URL("../../../wrangler.toml", import.meta.url)),
      "utf8"
    );
    const models = facets(CHANGELOG_ENTRIES)
      .find((facet) => facet.group === "model")
      ?.options.map((option) => option.value);
    for (const m of toml.matchAll(/^[A-Z_]*_MODEL\s*=\s*"([^"]*)"/gm)) {
      for (const id of m[1].split(",")) {
        if (id.trim()) expect(models).toContain(id.trim());
      }
    }
  });
});
