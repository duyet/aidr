import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DEV_CLERK_SKIP = /process\.env\??\.CLERK_SECRET_KEY/;

function jsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return jsFiles(path);
    return entry.name.endsWith(".js") ? [path] : [];
  });
}

export function devClerkSkipFiles(serverRoot: string): string[] {
  return jsFiles(serverRoot).filter((file) =>
    DEV_CLERK_SKIP.test(readFileSync(file, "utf8"))
  );
}

export function filesWithText(serverRoot: string, text: string): string[] {
  return jsFiles(serverRoot).filter((file) =>
    readFileSync(file, "utf8").includes(text)
  );
}

export function devBuildMessage(files: string[]): string {
  return `dist/server looks like a dev build: the DEV branch of src/start.ts is compiled in, so it carries the dev-only Clerk skip (${files.join(", ")}). Vite fixes import.meta.env.DEV from the NODE_ENV of the build, not of this check. Rebuild with NODE_ENV=production (or unset) and run this check again.`;
}
