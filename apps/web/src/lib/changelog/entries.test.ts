/**
 * /changelog is assembled, not written: these checks keep it complete (every
 * release, every ranking note), linkable (unique anchors), and honest in
 * Vietnamese (no English shown in place of a missing translation).
 */
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ALGORITHM_ENTRIES } from "../../content/releases/algorithm";
import {
  EARLIER_ENTRIES,
  EXTENSION_ENTRIES,
} from "../../content/releases/earlier";
import { RELEASES } from "../releases/index";
import { CHANGELOG_ENTRIES, sortKey } from "./entries";
import { facets } from "./filter";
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

  it("has a Vietnamese title for every entry and never an English line in its place", () => {
    for (const entry of CHANGELOG_ENTRIES) {
      expect(entry.title.vi.trim(), entry.id).not.toBe("");
      expect(entry.title.en.trim(), entry.id).not.toBe("");
      for (const item of entry.items) {
        if (item.vi !== undefined) expect(item.vi, entry.id).not.toBe(item.en);
      }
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
        for (const src of [image.en, image.vi]) {
          if (src) expect(existsSync(PUBLIC + src), src).toBe(true);
        }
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
