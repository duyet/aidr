#!/usr/bin/env tsx
/**
 * CPU profile of the story page render inside workerd (wrangler dev on the
 * production build), not Node. Seeds a throwaway local D1 with clones of one
 * real story, starts `wrangler dev` on dist/server, drives the inspector's
 * Profiler over N cache-missing story requests and splits the sampled CPU by
 * original source (via the build's source maps).
 *
 *   pnpm --filter @aidr/web exec vite build
 *   pnpm --filter @aidr/web exec tsx scripts/story-render-profile.ts [--requests 120] [--out DIR]
 *
 * Every request names a different story, so neither the Worker cache nor the
 * R2 HTML cache can answer it: each one is the production miss path. Local
 * workerd runs a live clock and no CPU limits, so absolute numbers run
 * higher or lower than production; compare runs of this script with each
 * other, not with `wrangler tail` cpuTime.
 */
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : (process.argv[i + 1] ?? fallback);
}

const REQUESTS = Number(arg("requests", "120"));
const WARMUP = 10;
const PORT = Number(arg("port", "8799"));
const INSPECTOR_PORT = Number(arg("inspector-port", "9239"));
const outDir = arg("out", mkdtempSync(join(tmpdir(), "story-profile-")));
mkdirSync(outDir, { recursive: true });
/** A copy of `dist` lets two builds be profiled turn about. */
const serverDir = join(resolve(arg("dist", join(webRoot, "dist"))), "server");

if (!existsSync(join(serverDir, "wrangler.json"))) {
  throw new Error("No dist/server build: run `vite build` first");
}

// ---------------------------------------------------------------- seed D1 --

type Fixture = {
  id: string;
  url: string;
  title: string;
  title_vi: string | null;
  summary: string | null;
  summary_vi: string | null;
  category: string | null;
  published_at: number;
  points: number;
  comments: number;
  rank_score: number;
  source_id: string;
  source_lang: string;
  tags: string[];
  llm_tokens: number;
  image_url: string | null;
  media_manifest?: unknown;
  sources: {
    kind: string;
    author: string | null;
    posted_at: number | null;
    quote: string | null;
    url: string | null;
  }[];
  content_log?: {
    field: string;
    lang: string;
    before_text: string | null;
    after_text: string | null;
    reason: string;
    created_at: number;
  }[];
};

const story = JSON.parse(
  readFileSync(
    join(webRoot, "scripts/fixtures/story-profile/story.json"),
    "utf8"
  )
) as Fixture;

const sql = (v: unknown): string =>
  v === null || v === undefined
    ? "NULL"
    : typeof v === "number"
      ? String(v)
      : `'${String(v).replaceAll("'", "''")}'`;

/** Clone i gets its own 8-hex prefix, so every request is a cache miss. */
const cloneId = (i: number) =>
  `f${i.toString(16).padStart(7, "0")}${story.id.slice(8)}`;
const COUNT = WARMUP + REQUESTS + 1;

const lines: string[] = [
  `INSERT OR IGNORE INTO sources (id, name, type) VALUES (${sql(story.source_id)}, 'Fixture', 'rss');`,
];
for (let i = 0; i < COUNT; i++) {
  const id = cloneId(i);
  lines.push(
    `INSERT OR REPLACE INTO items (id, source_id, url, title, summary, published_at, fetched_at, points, comments, category, tags, rank_score, status, llm_tokens, image_url, source_lang, media_manifest) VALUES (${[
      id,
      story.source_id,
      `${story.url}?clone=${i}`,
      story.title,
      story.summary,
      story.published_at,
      story.published_at,
      story.points,
      story.comments,
      story.category,
      JSON.stringify(story.tags),
      story.rank_score,
      "published",
      story.llm_tokens,
      story.image_url,
      story.source_lang,
      JSON.stringify(story.media_manifest ?? []),
    ]
      .map(sql)
      .join(", ")});`,
    `INSERT OR REPLACE INTO translations (item_id, lang, title, summary) VALUES (${[id, "vi", story.title_vi, story.summary_vi].map(sql).join(", ")});`
  );
  story.sources.forEach((s, position) => {
    lines.push(
      `INSERT OR REPLACE INTO item_sources (item_id, position, kind, author, posted_at, quote, url) VALUES (${[id, position, s.kind, s.author, s.posted_at, s.quote, s.url].map(sql).join(", ")});`
    );
  });
  for (const log of story.content_log ?? []) {
    lines.push(
      `INSERT INTO item_content_log (item_id, lang, field, before_text, after_text, reason, created_at) VALUES (${[id, log.lang, log.field, log.before_text, log.after_text, log.reason, log.created_at].map(sql).join(", ")});`
    );
  }
}

const persist = join(outDir, "state");
const seedFile = join(outDir, "seed.sql");
writeFileSync(seedFile, `${lines.join("\n")}\n`);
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
  seedFile,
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
  dev.on("exit", (code) => fail(new Error(`wrangler dev exited ${code}`)));
});

// --------------------------------------------------------------- profiler --

type CallFrame = {
  functionName: string;
  url: string;
  lineNumber: number;
  columnNumber: number;
};
type ProfileNode = { id: number; callFrame: CallFrame; children?: number[] };
type Profile = {
  nodes: ProfileNode[];
  samples: number[];
  timeDeltas: number[];
  startTime: number;
  endTime: number;
};

/** Retried: the inspector proxy can lag "Ready on" by a moment. */
async function connectInspector(): Promise<WebSocket> {
  for (let attempt = 0; ; attempt++) {
    // The proxy refuses an upgrade with no Origin header.
    const socket = new WebSocket(`ws://127.0.0.1:${INSPECTOR_PORT}/ws`, {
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
  new Promise<unknown>((done) => {
    const id = nextId++;
    pending.set(id, done);
    ws.send(JSON.stringify({ id, method, params }));
  });

async function getStory(
  i: number
): Promise<{ status: number; bytes: number; ms: number }> {
  const t = performance.now();
  const res = await fetch(
    `http://127.0.0.1:${PORT}/${cloneId(i).slice(0, 8)}?lang=en`,
    {
      headers: {
        accept: "text/html",
        "user-agent": "Mozilla/5.0 story-profile",
      },
    }
  );
  const body = await res.text();
  return { status: res.status, bytes: body.length, ms: performance.now() - t };
}

async function profiled(label: string, from: number, count: number) {
  await send("Profiler.enable");
  await send("Profiler.setSamplingInterval", { interval: 50 });
  await send("Profiler.start");
  const results = [];
  for (let i = from; i < from + count; i++) results.push(await getStory(i));
  const { profile } = (await send("Profiler.stop")) as { profile: Profile };
  writeFileSync(join(outDir, `${label}.cpuprofile`), JSON.stringify(profile));
  const bad = results.filter((r) => r.status !== 200);
  if (bad.length)
    throw new Error(
      `${label}: ${bad.length} non-200 responses (first ${bad[0].status})`
    );
  return { profile, results };
}

// ------------------------------------------------------------- source maps --

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
type Seg = [
  col: number,
  src: number,
  line: number,
  srcCol: number,
  name: number,
];
type SourceMap = { sources: string[]; names: string[]; lines: Seg[][] };
const maps = new Map<string, SourceMap | null>();

function decodeMap(raw: {
  sources: string[];
  names?: string[];
  mappings: string;
}): SourceMap {
  const out: Seg[][] = [];
  let src = 0;
  let line = 0;
  let col = 0;
  let name = 0;
  for (const text of raw.mappings.split(";")) {
    const segs: Seg[] = [];
    let gen = 0;
    for (const part of text.split(",")) {
      if (!part) continue;
      const v: number[] = [];
      let shift = 0;
      let value = 0;
      for (const ch of part) {
        const d = B64.indexOf(ch);
        value += (d & 31) << shift;
        if (d & 32) shift += 5;
        else {
          v.push(value & 1 ? -(value >>> 1) : value >>> 1);
          value = 0;
          shift = 0;
        }
      }
      gen += v[0];
      if (v.length >= 4) {
        src += v[1];
        line += v[2];
        col += v[3];
        if (v.length >= 5) name += v[4];
        segs.push([gen, src, line, col, v.length >= 5 ? name : -1]);
      }
    }
    out.push(segs);
  }
  return { sources: raw.sources, names: raw.names ?? [], lines: out };
}

function mapFor(url: string): SourceMap | null {
  const m = /(assets\/[^/?#]+\.js|index\.js)$/.exec(url);
  if (!m) return null;
  const file = join(serverDir, m[1]);
  if (!maps.has(file)) {
    const mapFile = `${file}.map`;
    maps.set(
      file,
      existsSync(mapFile)
        ? decodeMap(JSON.parse(readFileSync(mapFile, "utf8")))
        : null
    );
  }
  return maps.get(file) ?? null;
}

/** Original source of a frame: "pkg" for node_modules, else the repo path. */
function origin(frame: CallFrame): { module: string; where: string } {
  if (!frame.url)
    return {
      module: frame.functionName || "(native)",
      where: frame.functionName,
    };
  const map = mapFor(frame.url);
  const segs = map?.lines[frame.lineNumber];
  let seg: Seg | undefined;
  for (const s of segs ?? []) {
    if (s[0] > frame.columnNumber) break;
    seg = s;
  }
  if (!(map && seg))
    return {
      module: frame.url.split("/").pop() ?? frame.url,
      where: frame.functionName,
    };
  const source = map.sources[seg[1]] ?? "?";
  const nm =
    /node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?(@[^/]+\/[^/]+|[^/]+)/.exec(
      source
    );
  const module = nm
    ? nm[1]
    : source.replace(/^(\.\.\/)+/, "").replace(/^apps\/web\//, "");
  const file = source.split("/").pop();
  return {
    module,
    where: `${module} ${file}:${seg[2] + 1} ${frame.functionName || "(anonymous)"}`,
  };
}

// ---------------------------------------------------------------- analysis --

const IDLE = new Set(["(idle)", "(root)"]);

/**
 * One bucket per sample, by the first rule any frame of its stack matches.
 * D1 goes first: locally the binding's fetch runs the D1 object on the same
 * thread, so its CPU lands here; in production it is an RPC and costs this
 * isolate little. The Cache API and R2 calls are simulated the same way, so a
 * native leaf called straight from the cache code is set apart too.
 */
const SIMULATED = new Set([
  "d1 binding (local sim)",
  "cache + r2 binding (local sim)",
]);
const CACHE_CODE = /^src\/lib\/(edge-cache|global-html-cache)\.ts$/;
const PHASES: [string, (o: { module: string; where: string }) => boolean][] = [
  ["d1 binding (local sim)", (o) => o.module === "cloudflare-internal:d1-api"],
  ["react render", (o) => o.module === "react-dom"],
  [
    "dehydration (seroval, ssr-server)",
    (o) =>
      o.module === "seroval" ||
      /ssr-server\.js|hydrationScripts\.js/.test(o.where),
  ],
  ["html rewriter (ssr-head)", (o) => o.module === "src/lib/ssr-head.ts"],
  [
    "router stream transform",
    (o) => /transformStreamWithRouter\.js/.test(o.where),
  ],
  [
    "cache + telemetry",
    (o) =>
      /^src\/lib\/(edge-cache|global-html-cache|usage|request-timing)\.ts/.test(
        o.module
      ),
  ],
  ["router + start", (o) => /^@tanstack\//.test(o.module)],
  ["app code", (o) => /^(src|worker|packages)\//.test(o.module)],
  ["garbage collector", (o) => o.module === "(garbage collector)"],
  ["native, no js stack", (o) => o.module === "(program)"],
];

function analyse(label: string, profile: Profile, requests: number) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes)
    for (const c of n.children ?? []) parent.set(c, n.id);
  const info = new Map(profile.nodes.map((n) => [n.id, origin(n.callFrame)]));
  const self = new Map<string, number>();
  const selfFn = new Map<string, number>();
  const phases = new Map<string, number>();
  const inclusive = new Map<string, number>();
  const moduleInclusive = new Map<string, number>();
  let busy = 0;
  let app = 0;
  let idle = 0;
  profile.samples.forEach((nodeId, i) => {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000; // ms; delta before the next sample
    const leaf = byId.get(nodeId);
    if (!leaf || IDLE.has(leaf.callFrame.functionName)) {
      idle += dt;
      return;
    }
    busy += dt;
    const leafInfo = info.get(nodeId);
    const leafModule = leafInfo?.module ?? "?";
    self.set(leafModule, (self.get(leafModule) ?? 0) + dt);
    const leafWhere = leafInfo?.where ?? "?";
    selfFn.set(leafWhere, (selfFn.get(leafWhere) ?? 0) + dt);
    const seenWhere = new Set<string>();
    const seenModule = new Set<string>();
    const stack: { module: string; where: string }[] = [];
    for (
      let id: number | undefined = nodeId;
      id !== undefined;
      id = parent.get(id)
    ) {
      const o = info.get(id);
      if (!o || IDLE.has(o.where)) continue;
      stack.push(o);
      if (!seenWhere.has(o.where)) seenWhere.add(o.where);
      if (!seenModule.has(o.module)) seenModule.add(o.module);
    }
    const phase =
      !leaf.callFrame.url && CACHE_CODE.test(stack[1]?.module ?? "")
        ? "cache + r2 binding (local sim)"
        : (PHASES.find(([, test]) => stack.some(test))?.[0] ?? "other");
    if (!SIMULATED.has(phase)) app += dt;
    phases.set(phase, (phases.get(phase) ?? 0) + dt);
    for (const w of seenWhere) inclusive.set(w, (inclusive.get(w) ?? 0) + dt);
    for (const m of seenModule)
      moduleInclusive.set(m, (moduleInclusive.get(m) ?? 0) + dt);
  });
  const per = (ms: number) => Math.round((ms / requests) * 100) / 100;
  const top = (m: Map<string, number>, n: number) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, n)
      .map(([k, v]) => [per(v), k] as const);
  return {
    label,
    requests,
    cpuMsPerRequest: per(busy),
    /** busy minus the simulated bindings: the number to compare across runs. */
    appCpuMsPerRequest: per(app),
    idleMsPerRequest: per(idle),
    phases: top(phases, PHASES.length + 2),
    selfByModule: top(self, 25),
    selfByFunction: top(selfFn, 40),
    inclusiveByModule: top(moduleInclusive, 25),
    inclusiveByFunction: top(inclusive, 60),
  };
}

try {
  // first: the isolate's first render (lazy chunks load); early: the next
  // ones, still mostly unoptimised code; warm: after both.
  const first = await profiled("first", 0, 1);
  const early = await profiled("early", 1, WARMUP);
  const warm = await profiled("warm", WARMUP + 1, REQUESTS);
  const wall = warm.results.map((r) => r.ms).sort((a, b) => a - b);
  const report = {
    outDir,
    htmlBytes: warm.results[0].bytes,
    wallMsP50: Math.round(wall[Math.floor(wall.length / 2)] * 10) / 10,
    first: analyse("first", first.profile, 1),
    early: analyse("early", early.profile, WARMUP),
    warm: analyse("warm", warm.profile, REQUESTS),
  };
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  ws.close();
  stopDev();
}
process.exit(0);
