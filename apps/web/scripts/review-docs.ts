#!/usr/bin/env tsx
/**
 * Copy DOC: lessons from stored review reports into the edition-review skill
 * and REVIEW.md. Does not call the model and does not commit. The workflow
 * opens a pull request when this script changes a file.
 *
 *   NEWS_ADMIN_TOKEN=… pnpm --filter @aidr/web exec tsx scripts/review-docs.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  docRules,
  standingLessons,
  withStandingRules,
} from "../worker/review-agent/memory";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
const FILES = [
  "apps/web/worker/review-agent/REVIEW.md",
  ".agents/skills/aidr-edition-review/SKILL.md",
];

async function reports(baseUrl: string, adminToken: string): Promise<string[]> {
  const res = await fetch(`${baseUrl}/api/admin/agent/review?limit=8`, {
    headers: { authorization: `Bearer ${adminToken}` },
  });
  if (!res.ok) throw new Error(`review reports HTTP ${res.status}`);
  const body = (await res.json()) as { runs?: { report?: string | null }[] };
  return standingLessons((body.runs ?? []).map((run) => run.report));
}

async function main(): Promise<number> {
  const adminToken = process.env.NEWS_ADMIN_TOKEN?.trim() ?? "";
  if (!adminToken) {
    console.log("docs: skipped, no admin token");
    return 0;
  }
  const baseUrl = process.env.AIDR_BASE_URL?.trim() || "https://aidr.today";
  const rules = docRules(await reports(baseUrl, adminToken));
  let changed = 0;
  for (const relative of FILES) {
    const file = path.join(REPO_ROOT, relative);
    const current = readFileSync(file, "utf8");
    const next = withStandingRules(current, rules);
    if (next === current) continue;
    writeFileSync(file, next);
    changed += 1;
  }
  console.log(`docs: ${rules.length} rules, ${changed} files`);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(
      `review-docs: ${error instanceof Error ? error.message : "failed"}`
    );
    process.exitCode = 1;
  }
);
