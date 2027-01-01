import { CHANNELS } from "../src/lib/analytics/events.js";
import { isStoryId } from "./votes.js";

const READ_KINDS = ["open", "outbound"] as const;
export type ReadKind = (typeof READ_KINDS)[number];

const READ_CHANNELS = [...CHANNELS, "web", "ios"] as const;
export type ReadChannel = (typeof READ_CHANNELS)[number];

export const READ_ROW_CAP = 2000;

export const READER_READ_MAX_BOOST = 0.15;
export const READER_READ_HALF = 800;
export const READ_DAY_CAP = 100;

export function readFactor(readCount = 0): number {
  if (!Number.isFinite(readCount) || readCount <= 0) return 1;
  return (
    1 + (READER_READ_MAX_BOOST * readCount) / (readCount + READER_READ_HALF)
  );
}

/** All-time opens by a person of this story plus stories merged into it. 0 when none.
 *  One primary-key lookup plus one seek of the merged-member index. Not a
 *  sum over item_reads, and not the two-day ranking count above. */
export const STORY_VIEWS_SQL = `COALESCE((SELECT o.opens FROM item_opens o WHERE o.item_id = i.id), 0) + COALESCE((
    SELECT SUM(o.opens) FROM items m INDEXED BY idx_items_merged_members
    JOIN item_opens o ON o.item_id = m.id
    WHERE m.duplicate_of = i.id AND m.status = 'merged'
  ), 0)`;

/** Left out of JSON when there is nothing to show. */
export function publicViews(count: unknown): number | undefined {
  const n = typeof count === "bigint" ? Number(count) : count;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n <= 0) {
    return undefined;
  }
  return n;
}

export const READ_COUNT_COLUMN = `COALESCE((
    SELECT SUM(MIN(day_count, ${READ_DAY_CAP})) FROM (
      SELECT SUM(r.count) AS day_count
      FROM item_reads r
      WHERE r.item_id IN (
          SELECT i.id UNION ALL
          SELECT m.id FROM items m INDEXED BY idx_items_merged_members
          WHERE m.duplicate_of = i.id AND m.status = 'merged')
        AND +r.day >= date('now', '-1 day') AND r.kind = 'open'
      GROUP BY r.day
    )
  ), 0) AS read_count`;

export const VIEW_CLASSES = ["human", "bot", "unsure"] as const;
export type ViewClass = (typeof VIEW_CLASSES)[number];

/** load: the page ran. act: this beacon is the person's tap. upgrade: move one unsure. */
export const READ_SIGNALS = ["load", "act", "upgrade"] as const;
export type ReadSignal = (typeof READ_SIGNALS)[number];

export interface ReadBeacon {
  itemId: string;
  kind: ReadKind;
  channel: ReadChannel;
  signal?: ReadSignal | null;
  webdriver?: boolean;
}

function oneOf<T extends string>(
  values: readonly T[],
  value: unknown
): value is T {
  return (
    typeof value === "string" && (values as readonly string[]).includes(value)
  );
}

export function parseReadBeacon(raw: unknown): ReadBeacon | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { item_id, kind, channel, signal, webdriver } = raw as Record<
    string,
    unknown
  >;
  if (typeof item_id !== "string" || !isStoryId(item_id)) return null;
  if (!oneOf(READ_KINDS, kind) || !oneOf(READ_CHANNELS, channel)) return null;
  if (signal !== undefined && !oneOf(READ_SIGNALS, signal)) return null;
  if (webdriver !== undefined && typeof webdriver !== "boolean") return null;
  return {
    itemId: item_id,
    kind,
    channel,
    signal: signal === undefined ? null : signal,
    webdriver: webdriver === true,
  };
}

/**
 * True only when Cloudflare actually sent botManagement.verifiedBot.
 * The field is part of Bot Management, which this plan may not include, so a
 * missing cf, a missing object, or a false value is not a bot. The score is
 * not read: that certainty number is the paid feature.
 */
export function isVerifiedBot(cf: unknown): boolean {
  if (typeof cf !== "object" || cf === null) return false;
  const management = (cf as { botManagement?: unknown }).botManagement;
  if (typeof management !== "object" || management === null) return false;
  return (management as { verifiedBot?: unknown }).verifiedBot === true;
}

/** A tap opens a story in the app and the extension. A web page can also load
 *  with nobody there, so it has to say that somebody acted. */
function openedByPerson(read: ReadBeacon): boolean {
  return (
    read.channel === "ios" ||
    read.channel === "extension" ||
    read.signal === "act"
  );
}

const BOT_UA =
  /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|python|curl|wget|httpclient|facebookexternalhit|preview|fetch|monitor/i;

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua);
}

/** Chrome packs an extension id as 32 characters from a-p. */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

export function isExtensionOrigin(origin: string | null): boolean {
  return origin !== null && EXTENSION_ORIGIN.test(origin);
}

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export type ReadOutcome = "counted" | "unknown_item" | "capped";

const UPSERT_READ = `INSERT INTO item_reads (item_id, day, channel, kind, count)
  VALUES (?, ?, ?, ?, 1)
  ON CONFLICT(item_id, day, channel, kind) DO UPDATE SET
    count = count + 1
  WHERE item_reads.count < ?`;

const ADD_HUMAN = `INSERT INTO item_opens (item_id, opens) VALUES (?, 1)
  ON CONFLICT(item_id) DO UPDATE SET opens = opens + 1`;

const ADD_UNSURE = `INSERT INTO item_opens (item_id, unsure) VALUES (?, 1)
  ON CONFLICT(item_id) DO UPDATE SET unsure = unsure + 1`;

/** One unsure open moves to a person. Nothing to move changes no row. */
const MOVE_UNSURE = `UPDATE item_opens SET opens = opens + 1, unsure = unsure - 1
  WHERE item_id = ? AND unsure > 0`;

async function published(db: D1Database, itemId: string): Promise<boolean> {
  const item = await db
    .prepare("SELECT 1 FROM items WHERE id = ? AND status = 'published'")
    .bind(itemId)
    .first();
  return item !== null;
}

export async function recordRead(
  db: D1Database,
  read: ReadBeacon,
  day: string
): Promise<ReadOutcome> {
  if (!(await published(db, read.itemId))) return "unknown_item";
  if (read.kind === "open" && read.signal === "upgrade") {
    await db.prepare(MOVE_UNSURE).bind(read.itemId).run();
    return "counted";
  }
  const upsert = db
    .prepare(UPSERT_READ)
    .bind(read.itemId, day, read.channel, read.kind, READ_ROW_CAP);
  if (read.kind === "outbound") {
    const result = await upsert.run();
    return result.meta.changes === 0 ? "capped" : "counted";
  }
  // READ_ROW_CAP bounds the ranking input. A person still counts past it.
  const [wrote] = await db.batch([
    upsert,
    db.prepare(openedByPerson(read) ? ADD_HUMAN : ADD_UNSURE).bind(read.itemId),
  ]);
  return wrote?.meta.changes === 0 ? "capped" : "counted";
}

function readLimitKey(ip: string, read: ReadBeacon): string {
  const signal = read.signal === "upgrade" ? "|upgrade" : "";
  return `${ip}|${read.itemId}|${read.kind}${signal}`;
}

export async function decideRead(input: {
  ua: string | null;
  fetchSite: string | null;
  origin?: string | null;
  cf?: unknown;
  ip: string | null;
  limiter: RateLimit | undefined;
  body: string;
  db: D1Database;
  day: string;
}): Promise<204 | 400 | 404> {
  // A chrome-extension:// page is a different site from aidr.today, host
  // permission or not. Let that origin through only when the beacon says
  // it is the extension. Every other cross-site beacon is dropped before
  // the body is parsed, as before.
  const extension =
    input.fetchSite === "cross-site" && isExtensionOrigin(input.origin ?? null);
  if (input.fetchSite === "cross-site" && !extension) return 204;
  if (isBotUserAgent(input.ua) || isVerifiedBot(input.cf)) return 204;
  let raw: unknown;
  try {
    raw = JSON.parse(input.body);
  } catch {
    return 400;
  }
  const read = parseReadBeacon(raw);
  if (!read) return 400;
  if (read.webdriver) return 204;
  if (extension && read.channel !== "extension") return 204;
  if (input.limiter) {
    if (!input.ip) return 204;
    const { success } = await input.limiter.limit({
      key: readLimitKey(input.ip, read),
    });
    if (!success) return 204;
  }
  const outcome = await recordRead(input.db, read, input.day);
  return outcome === "unknown_item" ? 404 : 204;
}
