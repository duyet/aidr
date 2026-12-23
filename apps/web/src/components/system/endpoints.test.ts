import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { API } from "./endpoints";

const ROUTES_DIR = fileURLToPath(new URL("../../routes/api", import.meta.url));

describe("system section endpoint map", () => {
  it("advertises exactly the thirteen granular sections", () => {
    expect(Object.keys(API).sort()).toEqual([
      "ab",
      "accounts",
      "activity",
      "audience",
      "extension",
      "llm",
      "mailStats",
      "models",
      "overview",
      "reads",
      "runs",
      "sources",
      "trends",
    ]);
    for (const path of Object.values(API)) {
      expect(path.startsWith("/api/system/")).toBe(true);
    }
  });

  it("maps every path to an existing route file", () => {
    const files = new Set(readdirSync(ROUTES_DIR));
    for (const [name, path] of Object.entries(API)) {
      const section = path.slice("/api/system/".length);
      const file = `system.${section}.ts`;
      expect(files.has(file), `${name} → ${file}`).toBe(true);
    }
  });
});
