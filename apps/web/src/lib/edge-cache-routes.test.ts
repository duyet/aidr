import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { edgeSearchParams } from "./edge-cache-routes";

const ROUTES_DIR = join(__dirname, "..", "routes");

const SAMPLE_PATH: Record<string, string> = {
  "$.tsx": "/nope/nope",
  "$cat.$slug.tsx": "/cat/slug",
  "$slug.tsx": "/74c9e10c",
  "about.tsx": "/about",
  "account.tsx": "/account",
  "brand.tsx": "/brand",
  "calendar.tsx": "/calendar",
  "changelog.tsx": "/changelog",
  "contribute.index.tsx": "/contribute",
  "contribute.new.tsx": "/contribute/new",
  "data.tsx": "/data",
  "date.$date.tsx": "/date/2026-10-12",
  "extension.tsx": "/extension",
  "feedback.ts": "/feedback",
  "index.tsx": "/",
  "ios.tsx": "/ios",
  "mail.index.tsx": "/mail",
  "mail.inbox.tsx": "/mail/inbox",
  "mcp.tsx": "/mcp",
  "privacy.tsx": "/privacy",
  "release.$version.tsx": "/release/v1.0.0",
  "release.index.tsx": "/release",
  "sign-in.$.tsx": "/sign-in",
  "sign-up.$.tsx": "/sign-up",
  "submit.tsx": "/submit",
  "subscribe.tsx": "/subscribe",
  "support.tsx": "/support",
  "terms.tsx": "/terms",
  "week.$week.tsx": "/week/2026-W41",
  "weeks.tsx": "/weeks",
  "models.tsx": "/models",
  "models_.compare.tsx": "/models/compare",
  "models_.$source.$org.$name.tsx": "/models/hf/qwen/qwen4-35b-a3b",
  "models_.benchmarks.$benchmark.tsx": "/models/benchmarks/gpqa_diamond",
  "papers.$date.tsx": "/papers/2026-12-11",
  "papers.index.tsx": "/papers",
  "papers.p.$paperId.tsx": "/papers/p/2612.11844",
};

const routeFiles = readdirSync(ROUTES_DIR, { withFileTypes: true })
  .filter(
    (e) =>
      e.isFile() &&
      /\.tsx?$/.test(e.name) &&
      !e.name.startsWith("-") &&
      !e.name.startsWith("__") &&
      !e.name.endsWith(".test.ts")
  )
  .map((e) => e.name);

describe("edgeSearchParams", () => {
  it("lists a sample path for every route file", () => {
    expect(routeFiles.filter((f) => !(f in SAMPLE_PATH))).toEqual([]);
  });

  it("never keys a route that declares validateSearch by locale alone", () => {
    for (const file of routeFiles) {
      const source = readFileSync(join(ROUTES_DIR, file), "utf8");
      if (!source.includes("validateSearch")) continue;
      expect(edgeSearchParams(SAMPLE_PATH[file]), file).toBeNull();
    }
  });

  it("keeps the Models listing, compare and leaderboards out of the model page class", () => {
    for (const path of [
      "/models",
      "/models/compare",
      "/models/benchmarks/gpqa_diamond",
      "/models/benchmarks/hle",
    ]) {
      expect(edgeSearchParams(path), path).toBeNull();
    }
  });

  it("keys story, archive and neutral pages by locale alone", () => {
    for (const path of [
      "/74c9e10c",
      "/date/2026-10-12",
      "/week/2026-W41",
      "/models/hf/qwen/qwen4-35b-a3b",
      "/models/openrouter/openai/gpt-6.3-astra",
      "/about",
      "/terms",
    ]) {
      expect([...(edgeSearchParams(path) ?? [])].sort(), path).toEqual([
        "lang",
        "locale",
      ]);
    }
  });
});
