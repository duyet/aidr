import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = fileURLToPath(new URL("../..", import.meta.url));

/** Runtime imports and re-exports. `import type` and `import()` do not match. */
const STATIC_IMPORT =
  /^(?:import|export)\s+(?!type\s)(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"']+)["']/gm;

function sourceFile(from: string, spec: string): string | undefined {
  const base = resolve(dirname(from), spec);
  const stem = base.replace(/\.js$/, "");
  return [base, `${stem}.ts`, `${stem}.tsx`, `${base}/index.ts`].find(
    (path) => existsSync(path) && statSync(path).isFile()
  );
}

/** Everything a page render evaluates through the route tree: local files as
 *  repo paths, packages by specifier. */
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

/** Used only inside API handlers, which load them with `import()`. Each one is
 *  CPU a new isolate would otherwise spend on its first page render
 *  (plans/story-render-profile-2026-12.md). */
const HANDLER_ONLY = [
  "@cf-wasm/og/workerd",
  "src/lib/day-og-render.ts",
  // Shares a chunk with satori, so importing it loads the renderer.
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
