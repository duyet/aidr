#!/usr/bin/env tsx
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collisionSkip, redactSecrets } from "./facebook-page-token.js";

/**
 * Sync local env → GitHub Actions secrets + Cloudflare Worker secrets.
 *
 * Usage (repo root):
 *   pnpm sync-env
 *   pnpm sync-env --dry-run
 *   pnpm sync-env --github
 *   pnpm sync-env --workers
 *   pnpm sync-env --github-env production
 *
 * Reads (later files win): root `.env` → `.env.local` → `.env.production` →
 * `.env.production.local`, then `apps/web` `.env` / `.env.local` /
 * `.env.production`. `apps/web/.dev.vars` is never read: it holds local-dev
 * values (Clerk test keys) that would overwrite the live ones.
 *
 * Never prints secret values — only key names and masked suffixes.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");
const appDir = join(rootDir, "apps/web");

const WORKER_NAME = "aidr";
const GH_REPO = "duyet/aidr";

export const WORKER_REQUIRED = [
  "ANYROUTER_API_KEY",
  "TELEGRAM_BOT_TOKEN",
  "NEWS_ADMIN_TOKEN",
  "CLERK_SECRET_KEY",
  "CLERK_WEBHOOK_SECRET",
] as const;

export const WORKER_OPTIONAL = [
  "CLERK_PUBLISHABLE_KEY",
  "NEWS_UNSUBSCRIBE_SECRET",
  "NOTIFY_WEBHOOK_URL",
  "NEWS_ADMIN_USER_IDS",
  // Chat ids. wrangler.toml [vars] has production defaults; a synced secret
  "TELEGRAM_VI_CHAT_ID",
  "TELEGRAM_EN_CHAT_ID",
  "GA4_SERVICE_ACCOUNT_JSON",
  "SENTRY_DSN",
  "TELEGRAM_OWNER_CHAT_ID",
  "GITHUB_ALERT_TOKEN",
  "CF_ANALYTICS_API_TOKEN",
  // R2 Admin Read & Write token and the aidr_analytics stream URL. Empty skips
  // the daily Basin rollup; charts then use only the live Analytics Engine window.
  "BASIN_SQL_TOKEN",
  "BASIN_INGEST_URL",
  "BASIN_INGEST_TOKEN",
  "POSTHOG_PROJECT_TOKEN",
  "POSTHOG_HOST",
  "FACEBOOK_PAGE_ID",
  "FACEBOOK_APP_ID",
  "FACEBOOK_PAGE_ACCESS_TOKEN",
  "FACEBOOK_GRAPH_VERSION",
  "SITE_URL",
  "MAIL_POSTAL_ADDRESS",
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "YOUTUBE_BROKER_SECRET",
  "YOUTUBE_WEB_CLIENT_ID",
  "YOUTUBE_WEB_CLIENT_SECRET",
  "YOUTUBE_TOKEN_MAX_AGE_DAYS",
  "YOUTUBE_CHANNEL_ID",
  "APNS_KEY_P8",
  "APNS_KEY_ID",
  "APNS_TEAM_ID",
  "AA_API_KEY",
  "FIRECRAWL_API_KEY",
  // Fine-grained PAT that starts the Claude review workflow. Empty skips it.
  "GITHUB_REVIEW_DISPATCH_TOKEN",
] as const;

const GITHUB_REQUIRED = [
  "CLOUDFLARE_API_TOKEN",
  "VITE_CLERK_PUBLISHABLE_KEY",
  "NEWS_ADMIN_TOKEN",
] as const;

const GITHUB_OPTIONAL = [
  "ANYROUTER_API_KEY",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_VI_CHAT_ID",
  "TELEGRAM_EN_CHAT_ID",
  "CLERK_SECRET_KEY",
  "CLERK_WEBHOOK_SECRET",
  "CLOUDFLARE_ACCOUNT_ID",
  "CLOUDFLARE_ZONE_ID",
  "CLERK_PUBLISHABLE_KEY",
  "SENTRY_DSN",
  "FACEBOOK_PAGE_ID",
  "FACEBOOK_APP_ID",
  "FACEBOOK_PAGE_ACCESS_TOKEN",
  "VITE_POSTHOG_PROJECT_TOKEN",
  "VITE_POSTHOG_HOST",
  "ELEVENLABS_API_KEY",
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "YOUTUBE_BROKER_SECRET",
  "ASC_KEY_ID",
  "ASC_ISSUER_ID",
  "ASC_KEY_P8",
  "APPLE_TEAM_ID",
  "ASC_CONTACT_PHONE",
] as const;

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const workersOnly = args.has("--workers") && !args.has("--github");
const githubOnly = args.has("--github") && !args.has("--workers");
const doWorkers = !githubOnly;
const doGithub = !workersOnly;
const failMissing = args.has("--fail-missing");

function githubEnvFlag(): string | undefined {
  const idx = process.argv.indexOf("--github-env");
  if (idx === -1) return "production";
  const next = process.argv[idx + 1];
  if (!next || next.startsWith("-")) return "production";
  if (next === "none" || next === "repo") return undefined;
  return next;
}

function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value) result[key] = value;
  }
  return result;
}

function promoteLegacyTelegramChat(env: Record<string, string>): void {
  if (!env.TELEGRAM_VI_CHAT_ID && env.TELEGRAM_CHAT_ID) {
    env.TELEGRAM_VI_CHAT_ID = env.TELEGRAM_CHAT_ID;
  }
  delete env.TELEGRAM_CHAT_ID;
}

function loadKeyFile(env: Record<string, string>, name: string): void {
  const path = env[`${name}_PATH`]?.replace(/^~(?=\/)/, os.homedir());
  delete env[`${name}_PATH`];
  if (!path || env[name]) return;
  if (!existsSync(path)) {
    console.warn(`  [warn] ${name}_PATH not found: ${path}`);
    return;
  }
  env[name] = readFileSync(path, "utf-8").trim();
}

export function loadEnvFiles(): {
  env: Record<string, string>;
  sources: string[];
} {
  const env: Record<string, string> = {};
  const sources: string[] = [];
  const files = [
    join(rootDir, ".env"),
    join(rootDir, ".env.local"),
    join(appDir, ".env"),
    join(appDir, ".env.local"),
    join(rootDir, ".env.production"),
    join(rootDir, ".env.production.local"),
    join(appDir, ".env.production"),
  ];
  for (const filePath of files) {
    if (!existsSync(filePath)) continue;
    Object.assign(env, parseEnvContent(readFileSync(filePath, "utf-8")));
    sources.push(filePath.replace(`${rootDir}/`, ""));
  }
  if (!env.CLERK_PUBLISHABLE_KEY && env.VITE_CLERK_PUBLISHABLE_KEY) {
    env.CLERK_PUBLISHABLE_KEY = env.VITE_CLERK_PUBLISHABLE_KEY;
  }
  if (!env.VITE_CLERK_PUBLISHABLE_KEY && env.CLERK_PUBLISHABLE_KEY) {
    env.VITE_CLERK_PUBLISHABLE_KEY = env.CLERK_PUBLISHABLE_KEY;
  }
  promoteLegacyTelegramChat(env);
  loadKeyFile(env, "ASC_KEY_P8");
  loadKeyFile(env, "APNS_KEY_P8");
  delete env.ANYROUTER_LOCAL_API_KEY;
  return { env, sources };
}

export function pick(
  env: Record<string, string>,
  required: readonly string[],
  optional: readonly string[]
): { present: Record<string, string>; missing: string[] } {
  const present: Record<string, string> = {};
  const missing: string[] = [];
  for (const key of required) {
    if (env[key]) present[key] = env[key];
    else missing.push(key);
  }
  for (const key of optional) {
    if (env[key]) present[key] = env[key];
  }
  return { present, missing };
}

function mask(value: string): string {
  return `**** (${value.length} chars)`;
}

function run(
  cmd: string,
  cmdArgs: string[],
  opts: { cwd?: string; input?: string } = {}
): { ok: boolean; stdout: string; stderr: string } {
  const result = spawnSync(cmd, cmdArgs, {
    cwd: opts.cwd ?? rootDir,
    input: opts.input,
    encoding: "utf-8",
    env: process.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  return {
    ok: result.status === 0,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function syncWorker(
  secrets: Record<string, string>,
  required: readonly string[]
): boolean {
  const keys = Object.keys(secrets);
  console.log(`\n[workers] ${WORKER_NAME} — ${keys.length} secret(s)`);
  for (const key of keys) console.log(`  · ${key}  ${mask(secrets[key])}`);

  if (dryRun) {
    console.log("  [dry-run] skip cf workers secrets bulk-edit");
    return true;
  }
  if (keys.length === 0) {
    console.log("  [skip] nothing to sync");
    return true;
  }

  // One bulk call is atomic. A name that is still a wrangler var (Cloudflare
  const skipped: string[] = [];
  const pending = { ...secrets };
  const tmpFile = join(
    os.tmpdir(),
    `aidr-worker-secrets-${process.pid}-${Date.now()}.json`
  );
  try {
    while (Object.keys(pending).length > 0) {
      writeFileSync(
        tmpFile,
        JSON.stringify(
          {
            secrets: Object.fromEntries(
              Object.entries(pending).map(([name, text]) => [
                name,
                { type: "secret_text", name, text },
              ])
            ),
          },
          null,
          2
        ),
        { mode: 0o600 }
      );
      const result = run(
        "pnpm",
        [
          "exec",
          "cf",
          "workers",
          "secrets",
          "bulk-edit",
          "--worker",
          WORKER_NAME,
          "--file",
          tmpFile,
        ],
        { cwd: appDir }
      );
      if (result.ok) break;
      const text = redactSecrets(
        `${result.stderr}\n${result.stdout}`,
        Object.values(secrets)
      );
      const step = collisionSkip(Object.keys(pending), text);
      if (!step) {
        console.error(`  [error] cf workers secrets bulk-edit failed`);
        if (text.trim()) console.error(text.trim());
        return false;
      }
      for (const name of step.skipped) delete pending[name];
      skipped.push(...step.skipped);
    }
  } finally {
    try {
      unlinkSync(tmpFile);
    } catch {}
  }

  if (skipped.length > 0) {
    console.log(
      `  [skip] still Worker vars (deploy without the var, then sync again): ${skipped.join(", ")}`
    );
  }
  const blocked = skipped.filter((key) => required.includes(key));
  if (blocked.length > 0) {
    console.error(
      `  [error] required secrets still Worker vars: ${blocked.join(", ")}`
    );
    return false;
  }
  console.log(`  [ok] Worker ${WORKER_NAME}`);
  return true;
}

function ensureGh(): boolean {
  const who = run("gh", ["auth", "status"]);
  if (!who.ok) {
    console.error(
      "  [error] gh not authenticated — run `gh auth login` (needs `repo` scope)"
    );
    return false;
  }
  return true;
}

function syncGithub(
  secrets: Record<string, string>,
  environment: string | undefined
): boolean {
  const keys = Object.keys(secrets);
  const dest = environment
    ? `${GH_REPO} env:${environment}`
    : `${GH_REPO} (repo)`;
  console.log(`\n[github] ${dest} — ${keys.length} secret(s)`);
  for (const key of keys) console.log(`  · ${key}  ${mask(secrets[key])}`);

  if (dryRun) {
    console.log("  [dry-run] skip gh secret set");
    return true;
  }
  if (keys.length === 0) {
    console.log("  [skip] nothing to sync");
    return true;
  }
  if (!ensureGh()) return false;

  let ok = true;
  for (const key of keys) {
    const args = ["secret", "set", key, "--repo", GH_REPO];
    if (environment) args.push("--env", environment);
    const result = run("gh", args, { input: secrets[key] });
    if (!result.ok) {
      ok = false;
      console.error(`  [error] failed ${key}`);
      if (result.stderr) console.error(`    ${result.stderr.trim()}`);
    }
  }

  if (ok && environment) {
    console.log(
      `\n[github] ${GH_REPO} (repo mirror) — ${keys.length} secret(s)`
    );
    for (const key of keys) {
      const result = run("gh", ["secret", "set", key, "--repo", GH_REPO], {
        input: secrets[key],
      });
      if (!result.ok) {
        ok = false;
        console.error(`  [error] failed repo ${key}`);
        if (result.stderr) console.error(`    ${result.stderr.trim()}`);
      }
    }
  }

  if (ok) console.log(`  [ok] GitHub secrets`);
  return ok;
}

function printHelp(): void {
  console.log(`Sync local env → GitHub Actions + Cloudflare Worker

Usage:
  pnpm sync-env                 # both targets (default)
  pnpm sync-env --dry-run       # show what would sync
  pnpm sync-env --workers       # Worker secrets only
  pnpm sync-env --github        # GitHub secrets only
  pnpm sync-env --github-env production   # default; use "none" for repo-only
  pnpm sync-env --fail-missing  # exit 1 if required keys absent

Env files (later wins):
  .env  .env.local  .env.production  .env.production.local
  apps/web/.env  .env.local  .env.production   (never .dev.vars)
`);
}

function main(): void {
  if (args.has("--help") || args.has("-h")) {
    printHelp();
    return;
  }

  console.log("aidr sync-env");
  if (dryRun) console.log("(dry-run — no remote writes)\n");

  const { env, sources } = loadEnvFiles();
  if (sources.length === 0) {
    console.error(
      "[error] no .env files found — copy .env.example → .env.local"
    );
    process.exit(1);
  }
  console.log(`[info] loaded ${sources.length} file(s): ${sources.join(", ")}`);

  let failed = false;
  let missingRequired = false;

  if (doWorkers) {
    const { present, missing } = pick(env, WORKER_REQUIRED, WORKER_OPTIONAL);
    if (missing.length) {
      missingRequired = true;
      console.warn(`\n[workers] missing required: ${missing.join(", ")}`);
    }
    if (!syncWorker(present, WORKER_REQUIRED)) failed = true;
  }

  if (doGithub) {
    const { present, missing } = pick(env, GITHUB_REQUIRED, GITHUB_OPTIONAL);
    if (missing.length) {
      missingRequired = true;
      console.warn(`\n[github] missing required: ${missing.join(", ")}`);
    }
    const ghEnv = githubEnvFlag();
    if (!syncGithub(present, ghEnv)) failed = true;
  }

  console.log("");
  if (failed) {
    console.error("[done] finished with errors");
    process.exit(1);
  }
  if (failMissing && missingRequired) {
    console.error("[done] required secrets missing");
    process.exit(1);
  }
  console.log("[done] sync complete");
}

if (resolve(process.argv[1] ?? "") === resolve(__filename)) {
  main();
}
