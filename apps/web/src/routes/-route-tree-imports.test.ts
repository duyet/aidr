import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../..", import.meta.url));

const STATIC_IMPORT =
  /^(?:import|export)\s+(?!type\s)(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gm;

function sourceFile(from: string, spec: string): string | undefined {
  const base = resolve(dirname(from), spec);
  const stem = base.replace(/\.js$/, "");
  return [base, `${stem}.ts`, `${stem}.tsx`, `${base}/index.ts`].find(
    (path) => existsSync(path) && statSync(path).isFile()
  );
}

function staticGraph(entries: string[]): Set<string> {
  const files = entries.map((entry) => resolve(webRoot, entry));
  const seen = new Set<string>(files.map((f) => relative(webRoot, f)));
  for (const file of files) {
    if (!/\.tsx?$/.test(file)) continue;
    const code = readFileSync(file, "utf8").replace(
      /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
      ""
    );
    for (const [, spec] of code.matchAll(STATIC_IMPORT)) {
      const next = spec.startsWith(".") ? sourceFile(file, spec) : undefined;
      const name = next ? relative(webRoot, next) : spec;
      if (seen.has(name)) continue;
      seen.add(name);
      if (next) files.push(next);
    }
  }
  return seen;
}

const HANDLER_ONLY = [
  "@cf-wasm/og/workerd",
  "src/lib/day-og-render.ts",
  "src/lib/og-fonts.ts",
  "worker/admin/auth.ts",
  "worker/admin/mcp.ts",
  "worker/admin/routes.ts",
  "worker/unmerge/plan.ts",
];

describe("route tree static imports", () => {
  const graph = staticGraph(["src/routeTree.gen.ts", "src/router.tsx"]);

  it("walks into the API routes and their libraries", () => {
    expect(graph).toContain("src/routes/api/admin.$.ts");
    expect(graph).toContain("src/lib/story-queries.ts");
  });

  it("leaves handler-only modules to import()", () => {
    expect(HANDLER_ONLY.filter((name) => graph.has(name))).toEqual([]);
  });

  it("names modules that exist", () => {
    for (const name of HANDLER_ONLY.filter((n) => !n.startsWith("@"))) {
      expect(existsSync(resolve(webRoot, name)), name).toBe(true);
    }
  });
});
