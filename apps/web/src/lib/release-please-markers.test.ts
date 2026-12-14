import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../.."
);
const githubDir = join(repoRoot, ".github");

interface ExtraFile {
  type?: string;
  path: string;
}

interface ReleaseConfig {
  packages: Record<string, { "extra-files"?: (string | ExtraFile)[] }>;
}

function genericExtraFiles(): string[] {
  const files: string[] = [];
  for (const name of readdirSync(githubDir)) {
    if (!/^release-please-.+\.json$/.test(name)) continue;
    const config = JSON.parse(
      readFileSync(join(githubDir, name), "utf8")
    ) as ReleaseConfig;
    for (const [pkg, opts] of Object.entries(config.packages)) {
      for (const extra of opts["extra-files"] ?? []) {
        const entry = typeof extra === "string" ? { path: extra } : extra;
        if (entry.type && entry.type !== "generic") continue;
        files.push(
          entry.path.startsWith("/")
            ? join(repoRoot, entry.path)
            : join(repoRoot, pkg, entry.path)
        );
      }
    }
  }
  return files;
}

describe("release-please generic extra files", () => {
  const files = genericExtraFiles();

  it("finds the configured files", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)("%s keeps its x-release-please-version marker", (file) => {
    expect(readFileSync(file, "utf8")).toContain("x-release-please-version");
  });
});
