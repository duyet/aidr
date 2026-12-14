import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The code that decides a story page's markup: the story route and every
 * component it reaches, found by following imports. The version is a hash of
 * those files, so a change to any of them gives every story page a new
 * version without anyone remembering to bump it. Static pages and the story
 * HTML cache keep a page only while its version is the build's
 * (plans/static-pages-2026-12.md).
 *
 * Not covered: modules outside `src/components` and the story route
 * (`src/lib`, the root shell, `@aidr/ui`, CSS). They change on most days, and
 * hashing them would retire every page on every deploy. Raise
 * STORY_RENDER_EPOCH when one of them changes story markup.
 */
export const STORY_RENDER_EPOCH = 1;

const STORY_ROUTE = "src/routes/$slug.tsx";
const IN_SCOPE = /^src\/(?:components\/|routes\/\$slug\.tsx$)/;
const IS_TEST = /(?:\.test\.|__tests__\/)/;
const SPECIFIER = [
  /\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*["']([^"']+)["']/g,
  /\bimport\(\s*["']([^"']+)["']\s*\)/g,
];
const SUFFIXES = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"];

const defaultRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function resolveImport(root: string, from: string, spec: string) {
  let base: string;
  if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else if (spec.startsWith("@/")) base = resolve(root, spec.slice(2));
  else return null;
  return (
    SUFFIXES.map((suffix) => base + suffix).find(
      (path) => existsSync(path) && statSync(path).isFile()
    ) ?? null
  );
}

export function storyRenderFiles(root: string = defaultRoot): string[] {
  const seen = new Set<string>();
  const visit = (path: string) => {
    const rel = relative(root, path);
    if (seen.has(rel) || !IN_SCOPE.test(rel) || IS_TEST.test(rel)) return;
    seen.add(rel);
    if (!/\.(?:tsx?|js)$/.test(rel)) return;
    const source = readFileSync(path, "utf8");
    for (const pattern of SPECIFIER) {
      for (const match of source.matchAll(pattern)) {
        const target = resolveImport(root, path, match[1]);
        if (target) visit(target);
      }
    }
  };
  visit(resolve(root, STORY_ROUTE));
  return [...seen].sort();
}

export function storyRenderVersion(root: string = defaultRoot): string {
  const hash = createHash("sha256").update(`epoch ${STORY_RENDER_EPOCH}\n`);
  for (const rel of storyRenderFiles(root)) {
    hash
      .update(`${rel}\0`)
      .update(readFileSync(resolve(root, rel)))
      .update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}
