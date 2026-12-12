import { readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const ASSET_HISTORY_PATH = "asset-history.json";

export const ASSET_RETENTION_MS = 9 * 24 * 60 * 60 * 1000;

interface AssetHistory {
  readonly built: readonly string[];
  readonly retired: Readonly<Record<string, number>>;
}

const ASSET_NAME = "[A-Za-z0-9_-][A-Za-z0-9._-]*";
const ASSET_PATH = new RegExp(`^assets/${ASSET_NAME}$`);

function assertAssetPaths(paths: readonly string[], source: string): void {
  const invalid = paths.filter((path) => !ASSET_PATH.test(path));
  if (invalid.length > 0) {
    throw new Error(
      `${source} has unsupported asset path(s): ${invalid.join(", ")}`
    );
  }
}

export function readBuildAssets(clientRoot: string): string[] {
  if (readdirSync(clientRoot).includes(ASSET_HISTORY_PATH)) {
    throw new Error(
      `${clientRoot} already holds ${ASSET_HISTORY_PATH} from an earlier carry; rebuild first`
    );
  }
  const paths = readdirSync(join(clientRoot, "assets"), {
    withFileTypes: true,
  }).map((entry) => `assets/${entry.name}${entry.isFile() ? "" : "/"}`);
  assertAssetPaths(paths, "the build");
  return paths.sort();
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === "object" && raw !== null && !Array.isArray(raw);
}

export function parseAssetHistory(raw: unknown, now: number): AssetHistory {
  if (!(isRecord(raw) && Array.isArray(raw.built) && isRecord(raw.retired))) {
    throw new Error("asset history must be { built: [...], retired: {...} }");
  }
  const built = raw.built.map(String);
  assertAssetPaths([...built, ...Object.keys(raw.retired)], "asset history");
  const retired: Record<string, number> = {};
  for (const [path, replacedAt] of Object.entries(raw.retired)) {
    if (typeof replacedAt !== "number" || !Number.isFinite(replacedAt)) {
      throw new Error(`asset history has an invalid time for ${path}`);
    }
    retired[path] = Math.min(replacedAt, now);
  }
  return { built, retired };
}

interface AssetCarryPlan {
  history: { built: string[]; retired: Record<string, number> };
  carry: string[];
}

export function planAssetCarry(
  current: readonly string[],
  live: AssetHistory,
  now: number,
  retentionMs: number = ASSET_RETENTION_MS,
  pinned: readonly string[] = []
): AssetCarryPlan {
  assertAssetPaths(current, "the build");
  assertAssetPaths(pinned, "the static pages");
  const building = new Set(current);
  const pins = new Set(pinned);
  const retired: Record<string, number> = {};
  for (const [path, replacedAt] of Object.entries(live.retired)) {
    if (building.has(path)) continue;
    if (now - replacedAt >= retentionMs && !pins.has(path)) continue;
    retired[path] = replacedAt;
  }
  for (const path of live.built) {
    if (!building.has(path)) retired[path] = now;
  }
  for (const path of pins) {
    if (!building.has(path) && !(path in retired)) retired[path] = now;
  }
  return {
    history: { built: [...building].sort(), retired },
    carry: Object.keys(retired).sort(
      (a, b) => retired[b] - retired[a] || (a < b ? -1 : a > b ? 1 : 0)
    ),
  };
}

export function deployCheckPages(homeHtml: string): string[] {
  const day = /href="(\/date\/\d{4}-\d{2}-\d{2}\?lang=en)"/.exec(homeHtml);
  const story = /href="(\/[0-9a-f]{8}\?lang=en)"/.exec(homeHtml);
  if (!day) throw new Error("home page links no day page");
  if (!story) throw new Error("home page links no story page");
  return ["/?lang=en", day[1], story[1]];
}

export function assetRefs(html: string, origin: string): string[] {
  const ownOrigin = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `(?<=["'=(])(?:${ownOrigin})?(/assets/${ASSET_NAME})(?![A-Za-z0-9._/-])`,
    "g"
  );
  const refs = new Set<string>();
  for (const match of html.matchAll(pattern)) refs.add(match[1]);
  return [...refs].sort();
}

export const MAX_ASSET_BYTES = 5 * 1024 * 1024;

const JAVASCRIPT = /^(text|application)\/(x-)?javascript$/;
const FONT = /^(font\/|application\/(x-)?font-)/;
const IMAGE = /^image\//;

const MEDIA_TYPES = new Map<string, RegExp>([
  ["js", JAVASCRIPT],
  ["css", /^text\/css$/],
  ["woff2", FONT],
  ["woff", FONT],
  ["ttf", FONT],
  ["otf", FONT],
  ["png", IMAGE],
  ["jpg", IMAGE],
  ["jpeg", IMAGE],
  ["gif", IMAGE],
  ["webp", IMAGE],
  ["avif", IMAGE],
  ["ico", IMAGE],
  ["svg", /^image\/svg\+xml$/],
]);

const NO_MEDIA_TYPE = "no expected content type for this file extension";

function expectedMediaType(path: string): RegExp | undefined {
  const dot = path.lastIndexOf(".");
  return dot === -1 ? undefined : MEDIA_TYPES.get(path.slice(dot + 1));
}

export function uncarriableAssets(paths: readonly string[]): string[] {
  return paths.filter((path) => !expectedMediaType(path));
}

export function assetBodyProblem(
  path: string,
  contentType: string,
  byteLength: number
): string | null {
  const expected = expectedMediaType(path);
  if (!expected) return NO_MEDIA_TYPE;
  const media = contentType.split(";")[0].trim().toLowerCase();
  if (!expected.test(media)) {
    return `content-type ${media || "(none)"} does not match the extension`;
  }
  if (byteLength > MAX_ASSET_BYTES) {
    return `${byteLength} bytes is over the ${MAX_ASSET_BYTES}-byte cap`;
  }
  return null;
}

export const REQUEST_TIMEOUT_MS = 15_000;

const CARRY_DEADLINE_MS = 5 * 60 * 1000;

export function timedFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

type Get = (url: string, init?: RequestInit) => Promise<Response>;

const ATTEMPTS = 3;
export const CARRY_CONCURRENCY = 24;

async function html(get: Get, url: string): Promise<string> {
  const res = await get(url, { headers: { accept: "text/html" } });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res.text();
}

async function seedFromCachedPages(
  get: Get,
  base: string
): Promise<LiveHistory> {
  const pages = [
    ...deployCheckPages(await html(get, `${base}/?lang=en`)),
    "/?lang=vi",
  ];
  const built = new Set<string>();
  for (const page of pages) {
    for (const ref of assetRefs(await html(get, `${base}${page}`), base)) {
      built.add(ref.slice(1));
    }
  }
  return { kind: "seeded", history: { built: [...built], retired: {} }, pages };
}

type LiveHistory =
  | { kind: "published"; history: AssetHistory }
  | { kind: "seeded"; history: AssetHistory; pages: readonly string[] }
  | { kind: "unreadable"; reason: string };

function describeError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  return e.cause instanceof Error
    ? `${e.message} (${e.cause.message})`
    : e.message;
}

async function readLiveHistory(
  get: Get,
  base: string,
  now: number
): Promise<LiveHistory> {
  try {
    const res = await get(`${base}/${ASSET_HISTORY_PATH}?t=${now}`, {
      headers: { "cache-control": "no-cache" },
    });
    if (res.status === 404) return await seedFromCachedPages(get, base);
    if (!res.ok) {
      throw new Error(`GET ${ASSET_HISTORY_PATH} -> HTTP ${res.status}`);
    }
    return {
      kind: "published",
      history: parseAssetHistory(await res.json(), now),
    };
  } catch (e) {
    return { kind: "unreadable", reason: describeError(e) };
  }
}

async function liveHistory(
  get: Get,
  base: string,
  now: number,
  warn: (message: string) => void
): Promise<AssetHistory> {
  const live = await readLiveHistory(get, base, now);
  switch (live.kind) {
    case "published":
      return live.history;
    case "seeded":
      warn(
        `${base}/${ASSET_HISTORY_PATH} not found; seeded from ${live.pages.join(", ")}`
      );
      return live.history;
    case "unreadable":
      warn(
        `could not read the live site (${live.reason}); deploying without carrying earlier assets, so HTML cached from earlier builds may load missing chunks until it expires`
      );
      return { built: [], retired: {} };
  }
}

type AssetFetch =
  | { kind: "ok"; bytes: Uint8Array }
  | { kind: "refused"; reason: string }
  | { kind: "failed"; reason: string };

async function download(
  get: Get,
  sleep: (ms: number) => Promise<void>,
  msLeft: () => number,
  base: string,
  path: string
): Promise<AssetFetch> {
  let result: AssetFetch = { kind: "failed", reason: "carry deadline reached" };
  for (let attempt = 1; attempt <= ATTEMPTS && msLeft() > 0; attempt++) {
    if (attempt > 1) await sleep(Math.min((attempt - 1) * 1000, msLeft()));
    result = await fetchAsset(get, base, path);
    if (result.kind !== "failed") return result;
  }
  return result;
}

async function fetchAsset(
  get: Get,
  base: string,
  path: string
): Promise<AssetFetch> {
  try {
    const res = await get(`${base}/${path}`);
    if (!res.ok) {
      await res.body?.cancel();
      const kind =
        res.status === 404 || res.status === 410 ? "refused" : "failed";
      return { kind, reason: `HTTP ${res.status}` };
    }
    const type = res.headers.get("content-type") ?? "";
    const declared = Number(res.headers.get("content-length") ?? 0);
    const early = assetBodyProblem(path, type, declared);
    if (early) {
      await res.body?.cancel();
      return { kind: "refused", reason: early };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    const problem = assetBodyProblem(path, type, bytes.byteLength);
    return problem
      ? { kind: "refused", reason: problem }
      : { kind: "ok", bytes };
  } catch (e) {
    return { kind: "failed", reason: describeError(e) };
  }
}

export function writeCarriedAsset(
  clientRoot: string,
  path: string,
  bytes: Uint8Array,
  write: (file: string, bytes: Uint8Array) => void = writeFileSync
): void {
  const out = join(clientRoot, path);
  const partial = `${out}.partial`;
  try {
    write(partial, bytes);
    renameSync(partial, out);
  } catch (e) {
    rmSync(partial, { force: true });
    throw e;
  }
}

export interface CarryOptions {
  base: string;
  built: readonly string[];
  pinned?: readonly string[];
  now: number;
  save: (path: string, bytes: Uint8Array) => void;
  warn: (message: string) => void;
  timeoutMs?: number;
  deadlineMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface CarryResult {
  history: AssetCarryPlan["history"];
  carried: number;
  attempted: number;
}

export async function carryLiveAssets(
  options: CarryOptions
): Promise<CarryResult> {
  const { base, now, save, warn } = options;
  const deadlineMs = options.deadlineMs ?? CARRY_DEADLINE_MS;
  const deadlineAt = Date.now() + deadlineMs;
  const msLeft = () => deadlineAt - Date.now();
  const get: Get = (url, init) =>
    timedFetch(
      url,
      init,
      Math.max(0, Math.min(options.timeoutMs ?? REQUEST_TIMEOUT_MS, msLeft()))
    );
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const plan = planAssetCarry(
    options.built,
    await liveHistory(get, base, now, warn),
    now,
    ASSET_RETENTION_MS,
    options.pinned
  );

  let carried = 0;
  const queue = [...plan.carry];
  const drop = (path: string, reason: string) => {
    delete plan.history.retired[path];
    warn(`not carried: /${path}: ${reason}`);
  };
  await Promise.all(
    Array.from({ length: CARRY_CONCURRENCY }, async () => {
      while (queue.length > 0 && msLeft() > 0) {
        const path = queue.shift() as string;
        const fetched = await download(get, sleep, msLeft, base, path);
        if (fetched.kind === "refused") {
          drop(path, fetched.reason);
        } else if (fetched.kind === "failed") {
          warn(
            `not carried this deploy, kept in the history: /${path}: ${fetched.reason}`
          );
        } else {
          try {
            save(path, fetched.bytes);
            carried++;
          } catch (e) {
            drop(path, `could not write it: ${describeError(e)}`);
          }
        }
      }
    })
  );
  if (queue.length > 0) {
    warn(
      `stopped carrying at the ${deadlineMs / 1000}s deadline; ${queue.length} file(s) not tried stay in the history`
    );
  }
  return { history: plan.history, carried, attempted: plan.carry.length };
}
