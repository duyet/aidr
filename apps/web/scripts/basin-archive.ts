/**
 * Dump the live account's Analytics Engine usage rollup and Worker request
 * hours, then try to land them in Basin on the AI;DR account.
 *
 *   pnpm exec tsx scripts/basin-archive.ts
 *
 * Prints counts only. Tokens stay in the environment and in /tmp.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  BASIN_ACCOUNT_ID,
  BASIN_BUCKET,
  recordsFromRollup,
} from "../worker/analytics-archive.js";
import { collectRollup } from "../worker/analytics-archive-job.js";
import { CF_ACCOUNT_ID } from "../worker/traffic.js";

const NEW = BASIN_ACCOUNT_ID;
/** GraphQL refuses a start older than 90 days. SQL keeps whatever it still has. */
const INTERVAL_DAYS = 88;

function tokenFromEnvFile(): string {
  const fromEnv = process.env.CF_ANALYTICS_API_TOKEN?.split(",")[0]?.trim();
  if (fromEnv) return fromEnv;
  const text = readFileSyncEnv();
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("CF_ANALYTICS_API_TOKEN=")) continue;
    const value = trimmed.slice("CF_ANALYTICS_API_TOKEN=".length).trim();
    const first = value.split(",")[0]?.replace(/^["']|["']$/g, "");
    if (first) return first;
  }
  throw new Error("CF_ANALYTICS_API_TOKEN is unset");
}

function readFileSyncEnv(): string {
  try {
    return readFileSync(
      new URL("../../../.env.local", import.meta.url),
      "utf8"
    );
  } catch {
    return "";
  }
}

function oauthToken(): string {
  const text = readFileSync(
    `${process.env.HOME}/.config/.wrangler/config/default.toml`,
    "utf8"
  );
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("oauth_token")) continue;
    return line.split("=").slice(1).join("=").trim().replace(/^"|"$/g, "");
  }
  throw new Error("wrangler oauth token missing");
}

async function cf(
  token: string,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json().catch(() => null)) as unknown;
  return { status: response.status, json };
}

async function main(): Promise<void> {
  const token = tokenFromEnvFile();
  const asOf = new Date().toISOString();
  const to = asOf;
  const from = new Date(Date.now() - INTERVAL_DAYS * 86_400_000).toISOString();
  const rollup = await collectRollup({
    token,
    accountId: CF_ACCOUNT_ID,
    asOf,
    intervalDays: INTERVAL_DAYS,
    trafficFrom: from,
    trafficTo: to,
  });
  const records = recordsFromRollup(rollup, asOf);
  const out = "/tmp/aidr-analytics-rollup.json";
  writeFileSync(out, JSON.stringify({ asOf, account: CF_ACCOUNT_ID, records }));
  console.log(
    JSON.stringify({
      file: out,
      usageDaily: rollup.usageDaily.length,
      usageVersions: rollup.usageVersions.length,
      usageActive: rollup.usageActive.length,
      traffic: rollup.traffic.length,
      records: records.length,
    })
  );

  const oauth = oauthToken();
  const bucket = await cf(oauth, "POST", `/accounts/${NEW}/r2/buckets`, {
    name: BASIN_BUCKET,
  });
  console.log("bucket", bucket.status);
  const catalog = await cf(
    oauth,
    "POST",
    `/accounts/${NEW}/r2-catalog/${BASIN_BUCKET}/enable`
  );
  console.log("catalog", catalog.status);
  const stream = await cf(
    oauth,
    "POST",
    `/accounts/${NEW}/pipelines/v1/streams`,
    {
      name: "aidr_analytics",
      format: { type: "json" },
      http: { enabled: true, authentication: true },
      worker_binding: { enabled: true },
      schema: {
        fields: [
          { name: "kind", type: "string", required: true },
          { name: "account", type: "string", required: true },
          { name: "bucket", type: "string", required: true },
          { name: "dim", type: "string", required: false },
          { name: "hits", type: "float64", required: false },
          { name: "requests", type: "float64", required: false },
          { name: "errors", type: "float64", required: false },
          { name: "wall_p50_us", type: "float64", required: false },
          { name: "wall_p99_us", type: "float64", required: false },
          { name: "duration_p99_us", type: "float64", required: false },
          { name: "dau", type: "float64", required: false },
          { name: "mau", type: "float64", required: false },
          { name: "installs", type: "float64", required: false },
          { name: "last_seen", type: "string", required: false },
          { name: "as_of", type: "string", required: true },
        ],
      },
    }
  );
  const streamBody = stream.json as {
    success?: boolean;
    result?: { id?: string; http?: { endpoint?: string } };
    errors?: { message?: string }[];
  };
  const endpoint = streamBody.result?.http?.endpoint;
  console.log(
    "stream",
    stream.status,
    streamBody.success ? "created" : streamBody.errors?.[0]?.message
  );
  if (endpoint && records.length > 0) {
    const ingestToken = process.env.BASIN_INGEST_TOKEN?.trim();
    const sent = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(ingestToken ? { authorization: `Bearer ${ingestToken}` } : {}),
      },
      body: JSON.stringify(records),
    });
    console.log("ingest", sent.status, records.length);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "dump failed");
  process.exit(1);
});
