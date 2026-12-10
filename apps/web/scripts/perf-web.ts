#!/usr/bin/env tsx
/**
 * Web performance baseline for the three tracked pages (home, a story, /ios),
 * measured on the production build served by workerd (wrangler dev on
 * dist/server) with a seeded local D1. Nothing here touches the network
 * beyond Lighthouse's own download through npx.
 *
 *   pnpm --filter @aidr/web exec vite build
 *   pnpm --filter @aidr/web exec tsx scripts/perf-web.ts [--runs 3] [--cpu 40] [--dist DIR] [--out FILE]
 *
 * Per page it reports:
 * - client JS and CSS the page loads, gzip (level 9 over the built files,
 *   matched by URL from Lighthouse's network log), and the request count;
 * - LCP, TBT and CLS, median of --runs Lighthouse runs, mobile form factor
 *   with Lighthouse's default simulated throttling (Moto G class CPU, slow 4G),
 *   third-party analytics blocked (see THIRD_PARTY);
 * - SSR CPU per cache-missing render: V8 profiler samples inside workerd,
 *   minus the local D1 simulation. A `__client_uat=1` cookie makes each
 *   request bypass the Worker cache, so every one renders.
 *
 * Stories are seeded with image_url = null so no request leaves the machine.
 * Compare runs of this script with each other, not with production.
 */
import {
  type ChildProcess,
  execFileSync,
  spawn,
  spawnSync,
} from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const webRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf("--" + name);
  return i === -1 ? fallback : (process.argv[i + 1] ?? fallback);
}
const RUNS = Number(arg("runs", "3"));
const CPU_REQUESTS = Number(arg("cpu", "40"));
const PORT = Number(arg("port", "8798"));
const INSPECTOR_PORT = Number(arg("inspector-port", "9238"));
const distDir = resolve(arg("dist", join(webRoot, "dist")));
const serverDir = join(distDir, "server");
const clientDir = join(distDir, "client");
const work = mkdtempSync(join(tmpdir(), "perf-web-"));
if (!existsSync(join(serverDir, "wrangler.json")))
  throw new Error("No dist/server build: run `vite build` first");

// ---------------------------------------------------------------- seed D1 --
const story = JSON.parse(
  readFileSync(
    join(webRoot, "scripts/fixtures/story-profile/story.json"),
    "utf8"
  )
);
const sql = (v: unknown) =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : "'" + String(v).replaceAll("'", "''") + "'";
const STORIES = 40;
const cloneId = (i: number) =>
  "e" + i.toString(16).padStart(7, "0") + story.id.slice(8);
const now = Math.floor(Date.now() / 1000);
const lines = [
  "INSERT OR IGNORE INTO sources (id, name, type) VALUES (" +
    sql(story.source_id) +
    ", 'Fixture', 'rss');",
];
for (let i = 0; i < STORIES; i++) {
  const id = cloneId(i);
  const at = now - 600 - i * 1800;
  lines.push(
    "INSERT OR REPLACE INTO items (id, source_id, url, title, summary, published_at, fetched_at, points, comments, category, tags, rank_score, status, llm_tokens, image_url, source_lang, media_manifest) VALUES (" +
      [
        id,
        story.source_id,
        story.url + "?clone=" + i,
        story.title + " #" + i,
        story.summary,
        at,
        at,
        story.points,
        story.comments,
        story.category,
        JSON.stringify(story.tags),
        story.rank_score - i,
        "published",
        story.llm_tokens,
        null,
        story.source_lang,
        "[]",
      ]
        .map(sql)
        .join(", ") +
      ");",
    "INSERT OR REPLACE INTO translations (item_id, lang, title, summary) VALUES (" +
      [id, "vi", story.title_vi + " #" + i, story.summary_vi]
        .map(sql)
        .join(", ") +
      ");"
  );
  for (const [position, s] of (
    story.sources as Record<string, unknown>[]
  ).entries()) {
    lines.push(
      "INSERT OR REPLACE INTO item_sources (item_id, position, kind, author, posted_at, quote, url) VALUES (" +
        [id, position, s.kind, s.author, s.posted_at, s.quote, s.url]
          .map(sql)
          .join(", ") +
        ");"
    );
  }
}
// Today's TL;DR, as production has one: without it the home page builds
// its fallback digest on the client, a path production does not take.
const bullets = (lang: "en" | "vi") =>
  JSON.stringify(
    Array.from({ length: 6 }, (_, i) => ({
      text: (lang === "vi" ? story.summary_vi : story.summary) ?? story.title,
      item_ids: [cloneId(i)],
    }))
  );
const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
lines.push(
  "INSERT OR REPLACE INTO tldr_snapshots (date, bullets_en, bullets_vi, created_at) VALUES (" +
    [today, bullets("en"), bullets("vi"), now].map(sql).join(", ") +
    ");"
);
const persist = join(work, "state");
writeFileSync(join(work, "seed.sql"), lines.join("\n") + "\n");
const wrangler = (args: string[]) =>
  execFileSync("pnpm", ["exec", "wrangler", ...args], {
    cwd: webRoot,
    stdio: ["ignore", "ignore", "inherit"],
    env: { ...process.env, CI: "1" },
  });
wrangler([
  "d1",
  "migrations",
  "apply",
  "DB",
  "--local",
  "--persist-to",
  persist,
]);
wrangler([
  "d1",
  "execute",
  "DB",
  "--local",
  "--persist-to",
  persist,
  "--file",
  join(work, "seed.sql"),
]);

// ------------------------------------------------------------ wrangler dev --
const dev: ChildProcess = spawn(
  "pnpm",
  [
    "exec",
    "wrangler",
    "dev",
    "-c",
    join(serverDir, "wrangler.json"),
    "--ip",
    "127.0.0.1",
    "--port",
    String(PORT),
    "--inspector-port",
    String(INSPECTOR_PORT),
    "--persist-to",
    persist,
    "--show-interactive-dev-session=false",
  ],
  { cwd: webRoot, detached: true, stdio: ["ignore", "pipe", "pipe"] }
);
const stopDev = () => {
  try {
    if (dev.pid) process.kill(-dev.pid, "SIGTERM");
  } catch {
    // already gone
  }
};
process.on("exit", stopDev);
process.on("SIGINT", () => process.exit(130));
await new Promise<void>((ready, fail) => {
  const timer = setTimeout(
    () => fail(new Error("wrangler dev not ready in 90s")),
    90_000
  );
  const watch = (chunk: Buffer) => {
    if (chunk.toString().includes("Ready on")) {
      clearTimeout(timer);
      ready();
    }
  };
  dev.stdout?.on("data", watch);
  dev.stderr?.on("data", watch);
  dev.on("exit", (code) => fail(new Error("wrangler dev exited " + code)));
});
const origin = "http://127.0.0.1:" + PORT;
const PAGES = [
  { name: "home", path: "/?lang=en" },
  { name: "story", path: "/" + cloneId(0).slice(0, 8) + "?lang=en" },
  { name: "ios", path: "/ios?lang=en" },
];
for (const p of PAGES) {
  const res = await fetch(origin + p.path, {
    headers: { accept: "text/html" },
  });
  await res.text();
  if (res.status !== 200) throw new Error(p.name + ": HTTP " + res.status);
}

// --------------------------------------------------------------- SSR CPU --
type Node = {
  id: number;
  callFrame: { url: string; functionName: string };
  children?: number[];
};
type Profile = { nodes: Node[]; samples: number[]; timeDeltas: number[] };
async function connectInspector(): Promise<WebSocket> {
  for (let attempt = 0; ; attempt++) {
    const socket = new WebSocket("ws://127.0.0.1:" + INSPECTOR_PORT + "/ws", {
      headers: { Origin: "http://127.0.0.1" },
    } as unknown as string[]);
    const ok = await new Promise<boolean>((done) => {
      socket.onopen = () => done(true);
      socket.onerror = () => done(false);
    });
    if (ok) return socket;
    if (attempt === 20)
      throw new Error("inspector did not accept a connection");
    await new Promise((r) => setTimeout(r, 500));
  }
}
const ws = await connectInspector();
let nextId = 1;
const pending = new Map<number, (value: unknown) => void>();
ws.onmessage = (event) => {
  const msg = JSON.parse(String(event.data)) as {
    id?: number;
    result?: unknown;
  };
  if (msg.id !== undefined) pending.get(msg.id)?.(msg.result);
};
const send = (method: string, params: Record<string, unknown> = {}) =>
  new Promise<unknown>((done, fail) => {
    const id = nextId++;
    const timer = setTimeout(
      () => fail(new Error(method + ": no reply in 60s")),
      60_000
    );
    pending.set(id, (value) => {
      clearTimeout(timer);
      done(value);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });

/** App CPU in ms: busy samples whose stack does not run the local D1 or cache simulation. */
function appCpu(profile: Profile): number {
  const parent = new Map<number, number>();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const simulated = new Map<number, boolean>();
  const isSim = (id: number): boolean => {
    const known = simulated.get(id);
    if (known !== undefined) return known;
    const url = byId.get(id)?.callFrame.url ?? "";
    const p = parent.get(id);
    const v =
      url.startsWith("cloudflare-internal:") || (p !== undefined && isSim(p));
    simulated.set(id, v);
    return v;
  };
  let ms = 0;
  profile.samples.forEach((nodeId, i) => {
    const fn = byId.get(nodeId)?.callFrame.functionName;
    if (fn === "(idle)" || fn === "(root)" || fn === "(program)") return;
    if (isSim(nodeId)) return;
    ms += (profile.timeDeltas[i + 1] ?? 0) / 1000;
  });
  return ms;
}

const ssrCpu: Record<string, number> = {};
await send("Profiler.enable");
await send("Profiler.setSamplingInterval", { interval: 50 });
for (const p of PAGES) {
  // Warm the isolate's code for this route first: production misses are
  // mostly early or warm renders, and a single cold sample is noise.
  for (let i = 0; i < 5; i++)
    await (
      await fetch(origin + p.path, {
        headers: { accept: "text/html", cookie: "__client_uat=1" },
      })
    ).text();
  // Batches of 10: one large profile can stall the inspector's reply.
  let cpuMs = 0;
  for (let done = 0; done < CPU_REQUESTS; done += 10) {
    await send("Profiler.start");
    for (let i = done; i < Math.min(done + 10, CPU_REQUESTS); i++) {
      const res = await fetch(origin + p.path, {
        headers: { accept: "text/html", cookie: "__client_uat=1" },
      });
      await res.text();
      if (res.status !== 200)
        throw new Error(p.name + " cpu: HTTP " + res.status);
    }
    const { profile } = (await send("Profiler.stop")) as { profile: Profile };
    cpuMs += appCpu(profile);
  }
  console.error(p.name, "ssr cpu sampled");
  ssrCpu[p.name] = Math.round((cpuMs / CPU_REQUESTS) * 10) / 10;
}
ws.close();

// ------------------------------------------------------------- Lighthouse --
type Audit = {
  numericValue?: number;
  details?: { items?: Array<Record<string, unknown>> };
};
const chrome =
  process.env.CHROME_PATH ??
  ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
const THIRD_PARTY = [
  "*googletagmanager.com*",
  "*google-analytics.com*",
  "*analytics.google.com*",
  "*doubleclick.net*",
  "*j.duyet.net*",
  "*posthog.com*",
  "*seline.so*",
];
const median = (xs: number[]) =>
  [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const gzipCache = new Map<string, number>();
function gzipOf(url: string): number | null {
  const u = new URL(url);
  if (u.origin !== origin) return null;
  const file = join(clientDir, decodeURIComponent(u.pathname));
  if (!(existsSync(file) && statSync(file).isFile())) return null;
  if (!gzipCache.has(file))
    gzipCache.set(file, gzipSync(readFileSync(file), { level: 9 }).length);
  return gzipCache.get(file) ?? null;
}

const report: Record<string, Record<string, number>> = {};
for (const p of PAGES) {
  const samples: Array<Record<string, number>> = [];
  let network: Record<string, number> = {};
  for (let i = 0; i < RUNS; i++) {
    const res = spawnSync(
      "npx",
      [
        "--yes",
        "lighthouse@12",
        origin + p.path,
        "--output=json",
        "--quiet",
        "--form-factor=mobile",
        "--only-categories=performance",
        // Third-party analytics stay out of the trace: running them from a
        // test page would send fake page views, and their main-thread time is
        // not first-party work. TBT here is first-party only.
        ...THIRD_PARTY.map((p) => "--blocked-url-patterns=" + p),
        "--chrome-flags=--headless=new --no-sandbox",
      ],
      {
        encoding: "utf8",
        maxBuffer: 128 * 1024 * 1024,
        env: { ...process.env, CHROME_PATH: chrome },
      }
    );
    if (res.status !== 0)
      throw new Error(res.stderr || "lighthouse exited " + res.status);
    const audits = (JSON.parse(res.stdout) as { audits: Record<string, Audit> })
      .audits;
    samples.push({
      lcpMs: audits["largest-contentful-paint"]?.numericValue ?? Number.NaN,
      tbtMs: audits["total-blocking-time"]?.numericValue ?? Number.NaN,
      cls: audits["cumulative-layout-shift"]?.numericValue ?? Number.NaN,
    });
    if (i === 0) {
      const items = (audits["network-requests"]?.details?.items ??
        []) as Array<{
        url: string;
        resourceType?: string;
      }>;
      const real = items.filter((r) => !r.url.startsWith("data:"));
      let js = 0;
      let css = 0;
      for (const r of real) {
        const size = gzipOf(r.url);
        if (size === null) continue;
        if (r.resourceType === "Script") js += size;
        else if (r.resourceType === "Stylesheet") css += size;
      }
      network = { requests: real.length, jsGzip: js, cssGzip: css };
    }
  }
  report[p.name] = {
    ...network,
    lcpMs: Math.round(median(samples.map((s) => s.lcpMs))),
    tbtMs: Math.round(median(samples.map((s) => s.tbtMs))),
    cls: Math.round(median(samples.map((s) => s.cls)) * 1000) / 1000,
    ssrCpuMs: ssrCpu[p.name],
  };
  console.error(p.name, JSON.stringify(report[p.name]));
}
stopDev();
const out = arg("out", "");
if (out) writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
process.exit(0);
