#!/usr/bin/env tsx
/**
 * Stage AI;DR on the new Cloudflare account. Never attaches aidr.today.
 *
 * `pnpm sync-env` and `pnpm deploy` still use apps/web/wrangler.toml, which
 * is the live account and the live custom domain. Do not use them for this move.
 *
 *   pnpm cutover status     read-only. Says whether the domain may move.
 *   pnpm cutover sync       push Worker secrets from .env.local to the new account
 *   pnpm cutover catchup    copy rows inserted on production since the snapshot
 *   pnpm cutover deploy --confirm-no-domain
 *                           deploy dist/server with the domain route removed,
 *                           the new D1 id, and ingest paused
 *
 * Do not switch the domain until status prints "Switch the domain now."
 * That still requires the new zone to be active, aidr-og to match, and the
 * new worker to be paused so it cannot post to Telegram before DNS moves.
 * Run catchup once more after production ingest is paused, then switch.
 * In-place updates of existing rows are not in the delta. The last catchup
 * has to be a full export once writes have stopped.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadEnvFiles,
  pick,
  WORKER_OPTIONAL,
  WORKER_REQUIRED,
} from "./sync-env.js";

const NEW_ACCOUNT = "18bb51bef63a88086717388ed7f3008e";
const OLD_ACCOUNT = "7df185a18b98382c3240fa7ac4a37075";
const OLD_D1 = "0c8f3efe-0427-4268-8d9f-bb1a4bcbe427";
const DIRTY_D1 = "07f9f451-e5d1-4c34-8ab8-1a924a014267";
const CLEAN_D1 = "15bbc406-13ed-4c0d-94f8-1fef4d01f51b";
const DELETED_D1 = "7ec0478c-d9b0-4d55-8812-c0bd37409b32";
const NEW_ZONE = "1755470208630daa316dd428093aaaeb";
const STATE_PATH = "/tmp/aidr-cutover-state.json";
const CONFIG_PATH = "/tmp/aidr-cutover-wrangler.json";
const LAG_TABLES = ["items", "translations", "llm_calls"] as const;
const PAGE = 100;
const MAX_PAGES = 20;

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const appDir = join(rootDir, "apps/web");

export type CutoverGate = {
  secretsReady: boolean;
  missingSecrets: string[];
  bindingId: string | null;
  databaseId: string;
  lags: Record<(typeof LAG_TABLES)[number], number>;
  zoneStatus: string | null;
  schedulerPaused: boolean;
  r2Ready: boolean;
};

type ColumnInfo = { name: string; type: string; pk: number };

export function integerPrimaryKey(columns: ColumnInfo[]): string | null {
  const keys = columns.filter((column) => Number(column.pk) > 0);
  if (keys.length !== 1) return null;
  const column = keys[0];
  if (column && /int/i.test(column.type)) return column.name;
  return null;
}

export function rewriteForNewAccount(
  config: Record<string, unknown>,
  databaseId: string,
  databaseName = "aidr-next"
): Record<string, unknown> {
  if (
    databaseId === OLD_D1 ||
    databaseId === DELETED_D1 ||
    databaseId === DIRTY_D1 ||
    databaseId === OLD_ACCOUNT
  ) {
    throw new Error("refusing to bind the live, dirty, or deleted database");
  }
  if (!/^[A-Za-z0-9_-]+$/.test(databaseName)) {
    throw new Error("unsafe database name");
  }
  const next = structuredClone(config);
  delete next.configPath;
  delete next.userConfigPath;
  delete next.routes;
  next.account_id = NEW_ACCOUNT;
  const databases = next.d1_databases;
  if (!Array.isArray(databases)) throw new Error("config has no d1_databases");
  let bound = false;
  for (const entry of databases) {
    if (!entry || typeof entry !== "object") continue;
    const database = entry as {
      binding?: string;
      database_name?: string;
      database_id?: string;
    };
    if (database.binding === "DB") {
      database.database_name = databaseName;
      database.database_id = databaseId;
      bound = true;
    }
  }
  if (!bound) throw new Error("config has no DB binding");
  const vars =
    next.vars && typeof next.vars === "object"
      ? (next.vars as Record<string, unknown>)
      : {};
  vars.INGEST_SCHEDULER_PAUSED = "true";
  next.vars = vars;
  const encoded = JSON.stringify(next);
  if (
    encoded.includes(OLD_ACCOUNT) ||
    encoded.includes(OLD_D1) ||
    encoded.includes(DELETED_D1) ||
    encoded.includes('"custom_domain"')
  ) {
    throw new Error(
      "rewritten config still points at the live account, the live database, or a custom domain"
    );
  }
  return next;
}

export function switchDecision(gate: CutoverGate): {
  switchDomain: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (!gate.secretsReady) {
    reasons.push(
      `new worker is missing secret names: ${gate.missingSecrets.join(", ") || "unknown"}`
    );
  }
  if (gate.bindingId === DELETED_D1) {
    reasons.push("new worker still binds the deleted database");
  } else if (gate.bindingId !== gate.databaseId) {
    reasons.push(
      `new worker D1 binding is ${gate.bindingId ?? "missing"}, not ${gate.databaseId}`
    );
  }
  for (const table of LAG_TABLES) {
    const lag = gate.lags[table];
    if (lag > 0) reasons.push(`${table} is ${lag} rows behind production`);
    if (lag < 0) {
      reasons.push(
        `${table} has more rows on the new database than production`
      );
    }
  }
  if (gate.zoneStatus !== "active") {
    reasons.push(`new zone status is ${gate.zoneStatus ?? "unknown"}`);
  }
  if (!gate.schedulerPaused) {
    reasons.push("new worker ingest is not paused");
  }
  if (!gate.r2Ready) reasons.push("aidr-og object copy is not confirmed");
  return { switchDomain: reasons.length === 0, reasons };
}

/**
 * Copies one table's rows in key order, starting after `after`. Stops at the
 * first failed insert: a rerun resumes from the highest key on the new
 * database, so a row copied past the failure would hide the gap for good.
 */
export async function copyRows(opts: {
  after: number | null;
  readPage: (after: number | null) => Promise<D1Row[]>;
  insert: (row: D1Row) => Promise<unknown>;
  keyOf: (row: D1Row) => number;
}): Promise<{ copied: number; error: string | null; more: boolean }> {
  let after = opts.after;
  let copied = 0;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await opts.readPage(after);
    for (const row of rows) {
      try {
        await opts.insert(row);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          copied,
          error: `row ${opts.keyOf(row)}: ${message}`,
          more: true,
        };
      }
      copied += 1;
      after = opts.keyOf(row);
    }
    if (rows.length < PAGE) return { copied, error: null, more: false };
  }
  return { copied, error: null, more: true };
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw new Error(`unsafe identifier ${name}`);
  }
  return `"${name}"`;
}

function oauthToken(): string {
  const path = join(homedir(), ".config/.wrangler/config/default.toml");
  const line = readFileSync(path, "utf8")
    .split("\n")
    .find((entry) => entry.trim().startsWith("oauth_token"));
  const value = line
    ?.slice(line.indexOf("=") + 1)
    .trim()
    .replace(/^"|"$/g, "");
  if (!value) throw new Error("wrangler oauth token is missing");
  return value;
}

type D1Row = Record<string, unknown>;

async function d1(
  token: string,
  account: string,
  databaseId: string,
  sql: string,
  params: unknown[] = []
): Promise<D1Row[]> {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${databaseId}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    }
  );
  const body = (await response.json()) as {
    success?: boolean;
    errors?: { message?: string }[];
    result?: { results?: D1Row[] }[];
  };
  if (!response.ok || body.success === false) {
    const message = body.errors?.[0]?.message ?? `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body.result?.[0]?.results ?? [];
}

async function cfGet(token: string, url: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await response.json()) as {
    success?: boolean;
    errors?: { message?: string }[];
    result?: unknown;
  };
  if (!response.ok || body.success === false) {
    const message = body.errors?.[0]?.message ?? `HTTP ${response.status}`;
    throw new Error(message);
  }
  return body.result;
}

function readState(): { databaseId: string; databaseName: string } {
  const fallback = { databaseId: CLEAN_D1, databaseName: "aidr-next" };
  if (!existsSync(STATE_PATH)) return fallback;
  const parsed = JSON.parse(readFileSync(STATE_PATH, "utf8")) as {
    databaseId?: string;
    name?: string;
  };
  if (!parsed.databaseId) return fallback;
  return {
    databaseId: parsed.databaseId,
    databaseName: parsed.name || fallback.databaseName,
  };
}

function workerSecretNames(env: Record<string, string>): string[] {
  return Object.keys(pick(env, WORKER_REQUIRED, WORKER_OPTIONAL).present);
}

async function countLag(
  token: string,
  databaseId: string
): Promise<CutoverGate["lags"]> {
  const lags = { items: 0, translations: 0, llm_calls: 0 };
  for (const table of LAG_TABLES) {
    const sql = `SELECT COUNT(*) AS n FROM ${quoteIdent(table)}`;
    const oldRows = await d1(token, OLD_ACCOUNT, OLD_D1, sql);
    const newRows = await d1(token, NEW_ACCOUNT, databaseId, sql);
    const oldCount = Number(oldRows[0]?.n ?? 0);
    const newCount = Number(newRows[0]?.n ?? 0);
    lags[table] = oldCount - newCount;
  }
  return lags;
}

async function gather(): Promise<CutoverGate> {
  const token = oauthToken();
  const databaseId = readState().databaseId;
  const { env } = loadEnvFiles();
  const required = workerSecretNames(env).filter((name) =>
    (WORKER_REQUIRED as readonly string[]).includes(name)
  );
  const listed = async (account: string) =>
    (await cfGet(
      token,
      `https://api.cloudflare.com/client/v4/accounts/${account}/workers/scripts/aidr/secrets`
    )) as { name?: string }[];
  const actual = new Set(
    (await listed(NEW_ACCOUNT)).map((entry) => entry.name)
  );
  const live = new Set((await listed(OLD_ACCOUNT)).map((entry) => entry.name));
  const missing = [...new Set([...live, ...required])].filter(
    (name) => name && !actual.has(name)
  );
  const secretsReady = missing.length === 0;
  const settings = (await cfGet(
    token,
    `https://api.cloudflare.com/client/v4/accounts/${NEW_ACCOUNT}/workers/scripts/aidr/settings`
  )) as {
    bindings?: { type?: string; name?: string; id?: string }[];
  };
  const binding = settings.bindings?.find(
    (entry) => entry.type === "d1" && entry.name === "DB"
  );
  const pausedBinding = settings.bindings?.find(
    (entry) => entry.name === "INGEST_SCHEDULER_PAUSED"
  ) as { text?: string } | undefined;
  let zoneStatus: string | null = null;
  try {
    const zone = (await cfGet(
      token,
      `https://api.cloudflare.com/client/v4/zones/${NEW_ZONE}`
    )) as { status?: string };
    zoneStatus = zone.status ?? null;
  } catch {
    zoneStatus = null;
  }
  return {
    secretsReady,
    missingSecrets: missing,
    bindingId: binding?.id ?? null,
    databaseId,
    lags: await countLag(token, databaseId),
    zoneStatus,
    schedulerPaused:
      pausedBinding?.text === "true" || pausedBinding?.text === "1",
    r2Ready: false,
  };
}

async function status(): Promise<number> {
  const gate = await gather();
  const decision = switchDecision(gate);
  console.log("aidr cutover status");
  console.log(`  database ${gate.databaseId}`);
  console.log(`  binding ${gate.bindingId ?? "missing"}`);
  console.log(
    `  lag items ${gate.lags.items}, translations ${gate.lags.translations}, llm_calls ${gate.lags.llm_calls}`
  );
  console.log(`  zone ${gate.zoneStatus ?? "unknown"}`);
  console.log(`  ingest paused ${gate.schedulerPaused}`);
  console.log("  aidr-og copy is not confirmed by this command");
  if (decision.switchDomain) {
    console.log("Switch the domain now.");
    console.log(
      "Then unpause ingest on the new worker only after aidr.today answers from that account."
    );
  } else {
    console.log("Do not switch the domain.");
    for (const reason of decision.reasons) console.log(`  - ${reason}`);
  }
  return 0;
}

async function sync(): Promise<number> {
  const { env, sources } = loadEnvFiles();
  const { present, missing } = pick(env, WORKER_REQUIRED, WORKER_OPTIONAL);
  console.log(`aidr cutover sync (${sources.join(", ")})`);
  console.log(`  ${Object.keys(present).length} secret names`);
  if (missing.length > 0) {
    console.error(`  missing required: ${missing.join(", ")}`);
    return 1;
  }
  const file = join("/tmp", `aidr-cutover-secrets-${process.pid}.json`);
  const config = [
    'name = "aidr"',
    `account_id = "${NEW_ACCOUNT}"`,
    'compatibility_date = "2026-05-14"',
    "",
  ].join("\n");
  writeFileSync(CONFIG_PATH, config, { mode: 0o600 });
  writeFileSync(file, JSON.stringify(present), { mode: 0o600 });
  try {
    const result = spawnSync(
      "pnpm",
      ["exec", "wrangler", "secret", "bulk", file, "--config", CONFIG_PATH],
      { cwd: appDir, encoding: "utf8" }
    );
    if (result.status !== 0) {
      console.error(`secret bulk failed (exit ${result.status ?? 1})`);
      return 1;
    }
  } finally {
    try {
      unlinkSync(file);
    } catch {}
  }
  console.log("  uploaded to the new account only");
  return 0;
}

async function catchup(): Promise<number> {
  const token = oauthToken();
  const databaseId = readState().databaseId;
  const tables = await d1(
    token,
    OLD_ACCOUNT,
    OLD_D1,
    "SELECT name, sql FROM sqlite_master WHERE type = 'table'"
  );
  let copied = 0;
  let skipped = 0;
  const failed: string[] = [];
  for (const table of tables) {
    const name = String(table.name ?? "");
    if (
      !name ||
      name.startsWith("sqlite_") ||
      name.startsWith("_cf_") ||
      name === "d1_migrations"
    ) {
      continue;
    }
    const columns = (await d1(
      token,
      OLD_ACCOUNT,
      OLD_D1,
      `PRAGMA table_info(${quoteIdent(name)})`
    )) as ColumnInfo[];
    const key = integerPrimaryKey(columns);
    if (!key) {
      skipped += 1;
      continue;
    }
    const keySql = quoteIdent(key);
    const tableSql = quoteIdent(name);
    const oldMax = await maxKey(token, OLD_ACCOUNT, OLD_D1, tableSql, keySql);
    const newMax = await maxKey(
      token,
      NEW_ACCOUNT,
      databaseId,
      tableSql,
      keySql
    );
    if (oldMax == null || (newMax != null && oldMax <= newMax)) continue;
    const columnNames = columns.map((column) => column.name);
    const placeholders = columnNames.map(() => "?").join(", ");
    const names = columnNames.map(quoteIdent).join(", ");
    const result = await copyRows({
      after: newMax,
      keyOf: (row) => Number(row[key]),
      readPage: (after) =>
        d1(
          token,
          OLD_ACCOUNT,
          OLD_D1,
          `SELECT * FROM ${tableSql} WHERE (? IS NULL OR ${keySql} > ?) ORDER BY ${keySql} LIMIT ${PAGE}`,
          [after, after]
        ),
      insert: (row) =>
        d1(
          token,
          NEW_ACCOUNT,
          databaseId,
          `INSERT OR IGNORE INTO ${tableSql} (${names}) VALUES (${placeholders})`,
          columnNames.map((column) => row[column] ?? null)
        ),
    });
    copied += result.copied;
    if (result.error) {
      console.error(`  ${name} insert failed at ${result.error}`);
      failed.push(name);
    } else if (result.more) {
      console.log(
        `  ${name} still has rows after ${MAX_PAGES * PAGE}. Run catchup again.`
      );
    }
  }
  console.log(
    `aidr cutover catchup copied ${copied} inserted rows into ${databaseId}`
  );
  console.log(
    `  skipped ${skipped} tables with no single integer primary key. Those need a full export once writes stop.`
  );
  if (failed.length > 0) {
    console.error(
      `  stopped at the first failed insert in: ${failed.join(", ")}. Fix it and run catchup again.`
    );
    return 1;
  }
  return 0;
}

async function maxKey(
  token: string,
  account: string,
  databaseId: string,
  tableSql: string,
  keySql: string
): Promise<number | null> {
  const rows = await d1(
    token,
    account,
    databaseId,
    `SELECT MAX(${keySql}) AS max_id FROM ${tableSql}`
  );
  const value = rows[0]?.max_id;
  if (value == null) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function deploy(): number {
  if (!process.argv.includes("--confirm-no-domain")) {
    console.error(
      "refusing to deploy without --confirm-no-domain. This command never attaches aidr.today."
    );
    return 1;
  }
  const source = join(appDir, "dist/server/wrangler.json");
  if (!existsSync(source)) {
    console.error(
      "dist/server/wrangler.json is missing. Build @aidr/web first. Do not run pnpm deploy."
    );
    return 1;
  }
  const state = readState();
  const rewritten = rewriteForNewAccount(
    JSON.parse(readFileSync(source, "utf8")) as Record<string, unknown>,
    state.databaseId,
    state.databaseName
  );
  const deployConfig = join(appDir, "dist/server/wrangler.cutover.json");
  writeFileSync(deployConfig, JSON.stringify(rewritten), { mode: 0o600 });
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync(
      "pnpm",
      ["exec", "wrangler", "deploy", "--config", deployConfig],
      { cwd: appDir, encoding: "utf8" }
    );
  } finally {
    try {
      unlinkSync(deployConfig);
    } catch {}
  }
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) return result.status ?? 1;
  console.log(
    "Deployed to the new account with ingest paused and no custom domain."
  );
  console.log("Do not switch the domain until pnpm cutover status says so.");
  return 0;
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "status";
  if (command === "--help" || command === "-h") {
    console.log(
      "pnpm cutover status | sync | catchup | deploy --confirm-no-domain"
    );
    return;
  }
  const code =
    command === "status"
      ? await status()
      : command === "sync"
        ? await sync()
        : command === "catchup"
          ? await catchup()
          : command === "deploy"
            ? deploy()
            : 1;
  if (
    command !== "status" &&
    command !== "sync" &&
    command !== "catchup" &&
    command !== "deploy"
  ) {
    console.error(`unknown command ${command}`);
  }
  process.exit(code);
}

const invoked = resolve(process.argv[1] ?? "");
if (invoked === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
