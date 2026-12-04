import { type MailFont, normalizeMailFont } from "../../src/lib/mail-font.js";
import {
  type MailFormat,
  normalizeMailFormat,
} from "../../src/lib/mail-format.js";
import {
  type MailFrequency,
  normalizeMailFrequency,
  normalizeWeeklyDay,
  type WeeklyDay,
} from "../../src/lib/mail-frequency.js";
import { escapeHtml } from "../mail/markdown.js";
import { ensureMailSchema } from "../mail/schema.js";
import { recordMailStat } from "../mail/stats.js";
import { checkRateLimit, hashIp, ONE_DAY_SEC } from "../rate-limit.js";
import type { Env } from "../types.js";
import { notifyOwnerOfNewSubscriber } from "./owner-notify.js";
import {
  sendConfirmEmail,
  sendSettingsChangeEmail,
  sendWelcomeEmail,
} from "./send.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** RFC 2606 / 6761 reserved domains never receive mail; sending to them is a
 * guaranteed bounce that hurts sender reputation. */
const RESERVED_DOMAIN_RE =
  /(^|\.)(example\.(com|net|org)|test|example|invalid|localhost|local)$/i;

function isDeliverableDomain(email: string): boolean {
  const domain = email.split("@")[1] ?? "";
  return !RESERVED_DOMAIN_RE.test(domain);
}

export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

export function isValidEmail(email: unknown): email is string {
  return (
    typeof email === "string" && email.length <= 254 && EMAIL_RE.test(email)
  );
}

/** True iff `tz` is a IANA timezone name `Intl` actually recognizes. Guards
 * against a subscriber-supplied string that isn't a real timezone (typo,
 * garbage, or a non-IANA offset like "UTC+7") reaching storage or, worse,
 * throwing later when it's used to format a date. */
export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface SubscribeError {
  error: string;
  status: number;
}

export function isSubscribeError(value: unknown): value is SubscribeError {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as { error: unknown }).error === "string"
  );
}

export const SUBSCRIBE_SOURCES = ["news", "extension"] as const;
export type SubscribeSource = (typeof SUBSCRIBE_SOURCES)[number];
export const DIGEST_SIZES = [3, 5, 10] as const;
export type DigestSize = (typeof DIGEST_SIZES)[number];
const SUBSCRIBE_IP_LIMIT = 8;
// Per address, whatever the caller's IP: a rotating-IP loop must not be able
// to fill one inbox. No hourly cap: a reader whose first confirm mail never
// arrived signs up again at once and must get it again (#723).
const SUBSCRIBE_ADDRESS_DAILY_LIMIT = 3;

function normalizeDigestSize(value: unknown): DigestSize {
  const n = typeof value === "string" ? Number(value) : value;
  return DIGEST_SIZES.includes(n as DigestSize) ? (n as DigestSize) : 5;
}

function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!user || !domain) return "***";
  const head = user.slice(0, 1);
  return `${head}***@${domain}`;
}

async function hmacUnsubscribeToken(
  email: string,
  secret: string
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${email.toLowerCase()}:${crypto.randomUUID()}`)
  );
  return [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** A new token for each signup: HMAC(email and a nonce, secret) when
 * configured, UUID otherwise. Unsubscribing deletes the row, so a later
 * signup inserts a new one, and a token that repeated per address would let
 * links in the earlier signup's mail remove it (#723). Stored rows keep
 * their token. */
export async function deriveUnsubscribeToken(
  env: Env,
  email: string
): Promise<string> {
  if (env.NEWS_UNSUBSCRIBE_SECRET) {
    return hmacUnsubscribeToken(email, env.NEWS_UNSUBSCRIBE_SECRET);
  }
  return crypto.randomUUID();
}

function normalizeSource(source: unknown): SubscribeSource {
  return SUBSCRIBE_SOURCES.includes(source as SubscribeSource)
    ? (source as SubscribeSource)
    : "news";
}

/** A signup request body that passed validation; unknown values already fell
 * back to their defaults. */
export interface SubscribeInput {
  email: string;
  lang: "en" | "vi";
  timezone: string;
  source: SubscribeSource;
  digestSize: DigestSize;
  mailFormat: MailFormat;
  mailFont: MailFont;
  frequency: MailFrequency;
  weeklyDay: WeeklyDay;
}

/** Validates a POST body at the HTTP edge. Only the email can fail; `lang`
 * defaults to 'vi' unless 'en' is given, `timezone` to DEFAULT_TIMEZONE
 * unless it is a valid IANA name. */
export function parseSubscribeBody(
  body: unknown
): SubscribeInput | SubscribeError {
  const raw = (body ?? {}) as Record<string, unknown>;
  const email = raw.email;
  if (!isValidEmail(email) || !isDeliverableDomain(email)) {
    return { error: "invalid email", status: 400 };
  }
  return {
    email,
    lang: raw.lang === "en" ? "en" : "vi",
    timezone: isValidTimezone(raw.timezone) ? raw.timezone : DEFAULT_TIMEZONE,
    source: normalizeSource(raw.source),
    digestSize: normalizeDigestSize(raw.digest_size),
    mailFormat: normalizeMailFormat(raw.mail_format),
    mailFont: normalizeMailFont(raw.mail_font),
    frequency: normalizeMailFrequency(raw.frequency),
    weeklyDay: normalizeWeeklyDay(raw.weekly_day),
  };
}

/** Hands a best-effort job to the request's `waitUntil`, so the runtime keeps
 * it alive after the response returns. */
export type Schedule = (job: Promise<unknown>) => void;

/** Inserts a pending subscriber (double opt-in): the row stays
 * `confirmed = 0` until the confirmation link is clicked, and digests only go
 * to confirmed rows. An already-confirmed row is left unchanged; it gets a
 * mail whose link applies the submitted settings. */
export async function subscribe(
  env: Env,
  input: SubscribeInput,
  { ip, schedule }: { ip: string | null | undefined; schedule: Schedule }
): Promise<{ ok: true; pending: true } | SubscribeError> {
  const {
    email,
    lang: normalizedLang,
    timezone: normalizedTimezone,
    source: normalizedSource,
    digestSize: size,
    mailFormat: format,
    mailFont: font,
    frequency: cadence,
    weeklyDay: day,
  } = input;
  const token = await deriveUnsubscribeToken(env, email);
  const now = Date.now();

  await ensureMailSchema(env.DB);

  if (ip) {
    const ipHash = await hashIp(ip);
    const blocked = await checkRateLimit(env.DB, {
      table: "subscribe_attempts",
      column: "ip_hash",
      key: ipHash,
      windowSec: ONE_DAY_SEC,
      limit: SUBSCRIBE_IP_LIMIT,
      now,
    });
    if (blocked) {
      return { error: "too many subscribe attempts", status: 429 };
    }
    await env.DB.prepare(
      "INSERT INTO subscribe_attempts (ip_hash, created_at) VALUES (?, ?)"
    )
      .bind(ipHash, now)
      .run();
  } else {
    console.warn("subscribe: no cf context; skipping rate limit");
  }

  // Over the limit the answer stays the same as for any other address, so it
  // reveals nothing, but no mail is queued and no row changes.
  const addressKey = await hashIp(`address:${email.toLowerCase()}`);
  const addressWindow = {
    table: "subscribe_attempts",
    column: "ip_hash",
    key: addressKey,
    now,
  } as const;
  const addressBlocked = await checkRateLimit(env.DB, {
    ...addressWindow,
    windowSec: ONE_DAY_SEC,
    limit: SUBSCRIBE_ADDRESS_DAILY_LIMIT,
  });
  if (addressBlocked) return { ok: true, pending: true };
  await env.DB.prepare(
    "INSERT INTO subscribe_attempts (ip_hash, created_at) VALUES (?, ?)"
  )
    .bind(addressKey, now)
    .run();

  // A confirmed address keeps its settings until the mailbox owner clicks
  // the link. The response matches a new signup, so it does not reveal
  // whether the address is subscribed.
  const existing = await env.DB.prepare(
    "SELECT confirmed, lang, unsubscribe_token FROM subscribers WHERE email = ?"
  )
    .bind(email)
    .first<{ confirmed: number; lang: string; unsubscribe_token: string }>();
  if (existing?.confirmed === 1) {
    schedule(
      sendSettingsChangeEmail(
        env,
        {
          email,
          lang: existing.lang,
          unsubscribe_token: existing.unsubscribe_token,
        },
        {
          lang: normalizedLang,
          timezone: normalizedTimezone,
          digest_size: size,
          mail_format: format,
          mail_font: font,
          frequency: cadence,
          weekly_day: day,
        }
      ).catch((error) => {
        console.error(
          "settings change email skipped:",
          error instanceof Error ? error.message : "error"
        );
      })
    );
    return { ok: true, pending: true };
  }

  await env.DB.prepare(
    `INSERT INTO subscribers (email, lang, timezone, created_at, confirmed, unsubscribe_token, digest_size, mail_format, mail_font, frequency, weekly_day)
     VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       lang = excluded.lang, timezone = excluded.timezone,
       digest_size = excluded.digest_size, mail_format = excluded.mail_format,
       mail_font = excluded.mail_font,
       frequency = excluded.frequency, weekly_day = excluded.weekly_day
     WHERE subscribers.confirmed = 0`
  )
    .bind(
      email,
      normalizedLang,
      normalizedTimezone,
      now,
      token,
      size,
      format,
      font,
      cadence,
      day
    )
    .run();

  await env.DB.prepare(
    `INSERT INTO subscriber_sources (email, source, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET
       source = excluded.source, updated_at = excluded.updated_at`
  )
    .bind(email, normalizedSource, now)
    .run();

  const row = await env.DB.prepare(
    "SELECT confirmed, unsubscribe_token FROM subscribers WHERE email = ?"
  )
    .bind(email)
    .first<{ confirmed: number; unsubscribe_token: string }>();
  if (row?.confirmed === 1) return { ok: true, pending: true };

  // Confirmation mail is best-effort — the row stays pending if EMAIL is down
  // and the subscriber can submit the form again.
  schedule(
    sendConfirmEmail(env, {
      email,
      lang: normalizedLang,
      unsubscribe_token: row?.unsubscribe_token ?? token,
    }).catch((error) => {
      console.error(
        "confirm email skipped:",
        error instanceof Error ? error.message : "error"
      );
    })
  );

  return { ok: true, pending: true };
}

/** The settings carried by the settings-change mail's confirm link
 * (`settingsChangeUrl`), or undefined for a plain confirm link. */
export function settingsChangeFromParams(
  params: URLSearchParams
): Parameters<typeof updatePrefsByToken>[2] | undefined {
  if (!params.has("set_lang")) return undefined;
  return {
    lang: params.get("set_lang"),
    timezone: params.get("set_timezone"),
    digest_size: params.get("set_digest_size") ?? undefined,
    mail_format: params.get("set_mail_format") ?? undefined,
    mail_font: params.get("set_mail_font") ?? undefined,
    frequency: params.get("set_frequency") ?? undefined,
    weekly_day: params.get("set_weekly_day") ?? undefined,
  };
}

const CONFIRM_FORM_FIELD = /^(token|set_[a-z_]+)$/;

/** The page a mailed confirm link opens. Scanners that only fetch the URL see
 * a form and confirm nothing; a browser submits it at once by script. */
export function renderConfirmPage(params: URLSearchParams): string {
  const fields = [...params.entries()]
    .filter(([name]) => CONFIRM_FORM_FIELD.test(name))
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`
    )
    .join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><title>Confirm your subscription · AI;DR</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}button{font:inherit;font-weight:600;padding:12px 24px;background:#111;color:#fff;border:0;border-radius:6px;cursor:pointer}</style></head><body><form method="post" action="/api/subscribe/confirm">${fields}<button type="submit">Confirm subscription · Xác nhận đăng ký</button></form><script>document.forms[0].submit()</script></body></html>`;
}

/** Confirms a pending subscriber by the token sent in the confirmation mail,
 * then sends the welcome mail and tells the owner. Idempotent. With `prefs`
 * (the settings-change mail's link), also applies those settings. */
export async function confirmSubscription(
  env: Env,
  token: unknown,
  prefs: Parameters<typeof updatePrefsByToken>[2] | undefined,
  schedule: Schedule
): Promise<{ ok: true; token: string } | SubscribeError> {
  if (typeof token !== "string" || token.length === 0) {
    return { error: "token is required", status: 400 };
  }
  await ensureMailSchema(env.DB);
  const row = await env.DB.prepare(
    `SELECT s.email, s.lang, s.confirmed, s.frequency, s.weekly_day, src.source
     FROM subscribers s LEFT JOIN subscriber_sources src ON src.email = s.email
     WHERE s.unsubscribe_token = ?`
  )
    .bind(token)
    .first<{
      email: string;
      lang: string;
      confirmed: number;
      frequency: string | null;
      weekly_day: number | null;
      source: string | null;
    }>();
  if (!row) return { error: "not found", status: 404 };
  if (prefs) {
    const updated = await updatePrefsByToken(env, token, prefs);
    if (isSubscribeError(updated)) return updated;
  }
  if (row.confirmed === 1) return { ok: true, token };

  const claimed = await env.DB.prepare(
    "UPDATE subscribers SET confirmed = 1 WHERE unsubscribe_token = ? AND confirmed = 0"
  )
    .bind(token)
    .run();
  if (claimed.meta.changes === 0) return { ok: true, token };
  const email = row.email;
  const normalizedLang = row.lang === "en" ? "en" : "vi";
  const normalizedSource = normalizeSource(row.source);

  // Welcome mail is best-effort — confirmation still succeeds if EMAIL is down.
  schedule(
    sendWelcomeEmail(env, {
      email,
      lang: normalizedLang,
      unsubscribe_token: token,
      frequency: normalizeMailFrequency(prefs?.frequency ?? row.frequency),
      weekly_day: normalizeWeeklyDay(prefs?.weekly_day ?? row.weekly_day),
    }).catch((error) => {
      console.error(
        "welcome email skipped:",
        error instanceof Error ? error.message : "error"
      );
    })
  );

  schedule(
    (async () => {
      try {
        const totalRow = await env.DB.prepare(
          "SELECT COUNT(*) AS c FROM subscribers WHERE confirmed = 1"
        ).first<{ c: number }>();
        await notifyOwnerOfNewSubscriber(env, {
          email,
          lang: normalizedLang,
          source: normalizedSource,
          total: totalRow?.c ?? null,
        });
      } catch (error) {
        console.error(
          "owner notify skipped:",
          error instanceof Error ? error.message : "error"
        );
      }
    })()
  );

  return { ok: true, token };
}

/** Removes a subscriber and every row that holds their address or token, in one D1 batch. */
export async function unsubscribe(
  env: Env,
  token: unknown
): Promise<{ ok: true } | SubscribeError> {
  if (typeof token !== "string" || token.length === 0) {
    return { error: "token is required", status: 400 };
  }
  const row = await env.DB.prepare(
    "SELECT lang FROM subscribers WHERE unsubscribe_token = ?"
  )
    .bind(token)
    .first<{ lang: string }>();
  const byToken = "(SELECT email FROM subscribers WHERE unsubscribe_token = ?)";
  const statements = [
    `DELETE FROM subscriber_sources WHERE email IN ${byToken}`,
    `DELETE FROM email_sends WHERE email IN ${byToken}`,
    "DELETE FROM email_feedback WHERE subscriber_token = ?",
    "DELETE FROM subscribers WHERE unsubscribe_token = ?",
  ];
  const results = await env.DB.batch(
    statements.map((sql) => env.DB.prepare(sql).bind(token))
  );
  // Count the row that was actually removed: a repeated click deletes nothing.
  if (row && results.at(-1)?.meta?.changes) {
    await recordMailStat(env.DB, "unsubscribed", row.lang);
  }
  return { ok: true };
}

interface SubscriberPrefs {
  email_masked: string;
  lang: "en" | "vi";
  timezone: string;
  digest_size: DigestSize;
  mail_format: MailFormat;
  mail_font: MailFont;
  frequency: MailFrequency;
  weekly_day: WeeklyDay;
}

export async function getPrefsByToken(
  env: Env,
  token: unknown
): Promise<SubscriberPrefs | SubscribeError> {
  if (typeof token !== "string" || token.length === 0) {
    return { error: "token is required", status: 400 };
  }
  await ensureMailSchema(env.DB);
  const row = await env.DB.prepare(
    "SELECT email, lang, timezone, digest_size, mail_format, mail_font, frequency, weekly_day FROM subscribers WHERE unsubscribe_token = ?"
  )
    .bind(token)
    .first<{
      email: string;
      lang: string;
      timezone: string | null;
      digest_size: number | null;
      mail_format: string | null;
      mail_font: string | null;
      frequency: string | null;
      weekly_day: number | null;
    }>();
  if (!row) return { error: "not found", status: 404 };
  return {
    email_masked: maskEmail(row.email),
    lang: row.lang === "en" ? "en" : "vi",
    timezone: isValidTimezone(row.timezone) ? row.timezone : DEFAULT_TIMEZONE,
    digest_size: normalizeDigestSize(row.digest_size),
    mail_format: normalizeMailFormat(row.mail_format),
    mail_font: normalizeMailFont(row.mail_font),
    frequency: normalizeMailFrequency(row.frequency),
    weekly_day: normalizeWeeklyDay(row.weekly_day),
  };
}

export async function updatePrefsByToken(
  env: Env,
  token: unknown,
  prefs: {
    lang?: unknown;
    timezone?: unknown;
    digest_size?: unknown;
    mail_format?: unknown;
    mail_font?: unknown;
    frequency?: unknown;
    weekly_day?: unknown;
  }
): Promise<{ ok: true } | SubscribeError> {
  if (typeof token !== "string" || token.length === 0) {
    return { error: "token is required", status: 400 };
  }
  await ensureMailSchema(env.DB);
  const existing = await env.DB.prepare(
    "SELECT email FROM subscribers WHERE unsubscribe_token = ?"
  )
    .bind(token)
    .first<{ email: string }>();
  if (!existing) return { error: "not found", status: 404 };

  const lang = prefs.lang === "en" ? "en" : prefs.lang === "vi" ? "vi" : null;
  const timezone = isValidTimezone(prefs.timezone) ? prefs.timezone : null;
  const size =
    prefs.digest_size === undefined
      ? null
      : normalizeDigestSize(prefs.digest_size);
  const format =
    prefs.mail_format === undefined
      ? null
      : normalizeMailFormat(prefs.mail_format);
  const font =
    prefs.mail_font === undefined ? null : normalizeMailFont(prefs.mail_font);
  const cadence =
    prefs.frequency === undefined || prefs.frequency === null
      ? null
      : normalizeMailFrequency(prefs.frequency);
  const day =
    prefs.weekly_day === undefined || prefs.weekly_day === null
      ? null
      : normalizeWeeklyDay(prefs.weekly_day);

  await env.DB.prepare(
    `UPDATE subscribers SET
       lang = COALESCE(?, lang),
       timezone = COALESCE(?, timezone),
       digest_size = COALESCE(?, digest_size),
       mail_format = COALESCE(?, mail_format),
       mail_font = COALESCE(?, mail_font),
       frequency = COALESCE(?, frequency),
       weekly_day = COALESCE(?, weekly_day)
     WHERE unsubscribe_token = ?`
  )
    .bind(lang, timezone, size, format, font, cadence, day, token)
    .run();
  return { ok: true };
}
