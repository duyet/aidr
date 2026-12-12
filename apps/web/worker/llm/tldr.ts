import {
  collectBulletItemIds,
  extractBracketItemIds,
  stripBracketItemIds,
} from "../../src/lib/tldr-bullets";
import { groundTldrBullets } from "../tldr-grounding.js";
import { acceptsRepair, tldrBulletIssues } from "../translation-draft-check.js";
import {
  type KnowledgeRule,
  loadActiveRules,
  viSystemPrompt,
} from "../translation-knowledge.js";
import type { Env } from "../types.js";
import { callAnyrouter } from "./call.js";
import { parseJson } from "./json.js";
import { fenceUntrusted } from "./prompt-safety.js";
import {
  TLDR_FIRST_TOKEN_MS,
  TLDR_SLICE_MAX_MS,
  TRANSLATE_SLICE_MAX_MS,
} from "./timeouts.js";
import { TRANSLATE_MAX_TOKENS } from "./translate.js";
import { VI_STYLE } from "./vi-style.js";

export interface TldrItem {
  id: string;
  title: string;
  summary?: string;
  title_vi?: string;
}

export interface TldrBullet {
  text: string;
  item_ids: string[];
  /** One emoji the model picked for the story's topic (Telegram bullet mark). */
  emoji?: string;
}

/** A single emoji (with optional variation selector / ZWJ sequence), else
 *  undefined, so a model that returns text or several icons is ignored. */
function sanitizeBulletEmoji(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v || v.length > 16) return undefined;
  const graphemes = [
    ...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(v),
  ];
  if (graphemes.length !== 1) return undefined;
  return /\p{Extended_Pictographic}/u.test(v) ? v : undefined;
}

export interface TldrResult {
  bullets_en: TldrBullet[];
  bullets_vi: TldrBullet[];
  /** Total tokens burned across all attempts. Not attributed to any item;
   * logged for visibility, not currently persisted anywhere. */
  tokens: number;
  /** Last failure, when both attempts produced no usable bullets. */
  error?: string;
}

const EMPTY_TLDR: TldrResult = { bullets_en: [], bullets_vi: [], tokens: 0 };

/** One deadline shared by both generateTldr attempts. The `tldr` Workflow
 * step times out at 4 minutes (`TLDR_STEP`). Two 240s attempts could run for
 * 8, so the step threw before the retry or the title fallback ran and the
 * run wrote no snapshot; the 10s left over covers the D1 reads and write.
 * 230s: the first attempt (230-60 = 170s) must give the first hop of a
 * two-model TL;DR chain Laguna's full 102-119s, after modelAttemptTimeoutMs
 * reserves a slice for the fallback. */
export const TLDR_TIMEOUT_MS = 230_000;
/** Held back from the bilingual attempt so the EN-only retry still runs. */
export const TLDR_RETRY_RESERVE_MS = 60_000;

/** Chain budget for one TL;DR attempt, given what is left of the shared
 *  deadline. 0 means the budget is spent. */
export function tldrAttemptTimeoutMs(
  remainingMs: number,
  attemptsLeft: number
): number {
  if (remainingMs <= 0 || attemptsLeft <= 0) return 0;
  if (attemptsLeft === 1) return remainingMs;
  return Math.max(1, remainingMs - TLDR_RETRY_RESERVE_MS);
}

const BULLET_URL = /\b(?:https?:\/\/|www\.)\S+/gi;

/** Bullets go to email, Telegram and Facebook. A link a model copied from
 *  fetched text must not ride along; the story link is added by the sender. */
export function cleanBulletText(text: string): string {
  return stripBracketItemIds(text)
    .normalize("NFC")
    .replace(BULLET_URL, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Accepts the preferred `item_ids: string[]` shape as well as the legacy
 * single `item_id` (or `id`) string, normalizing everything to an array. */
function normalizeBullets(input: unknown): TldrBullet[] {
  if (!Array.isArray(input)) return [];
  const out: TldrBullet[] = [];
  for (const entry of input) {
    if (typeof entry === "string" && entry.trim()) {
      const text = entry.trim();
      out.push({
        text: cleanBulletText(text),
        item_ids: extractBracketItemIds(text),
      });
      continue;
    }
    if (entry && typeof entry === "object") {
      const e = entry as Record<string, unknown>;
      const text = typeof e.text === "string" ? e.text : undefined;
      if (!text) continue;
      const emoji = sanitizeBulletEmoji(e.emoji);
      out.push({
        text: cleanBulletText(text),
        item_ids: collectBulletItemIds(e, text),
        ...(emoji ? { emoji } : {}),
      });
    }
  }
  return out;
}

/** Accepts the documented `{bullets_en, bullets_vi}` shape as well as a
 * `{bullets: {en, vi}}` alternate the model sometimes returns, and tolerates
 * bullets that are plain strings or missing `item_id`. Token usage is
 * tracked separately in generateTldr, not part of this shape parsing. */
export function normalizeTldrResult(
  parsed: unknown
): Omit<TldrResult, "tokens"> {
  if (!parsed || typeof parsed !== "object") {
    return { bullets_en: [], bullets_vi: [] };
  }
  const p = parsed as Record<string, unknown>;
  const nested =
    p.bullets && typeof p.bullets === "object"
      ? (p.bullets as Record<string, unknown>)
      : null;

  return {
    bullets_en: normalizeBullets(p.bullets_en ?? nested?.en ?? p.en),
    bullets_vi: normalizeBullets(p.bullets_vi ?? nested?.vi ?? p.vi),
  };
}

/** The model sometimes hallucinates or truncates `item_id`s, which used to
 * make TL;DR bullets open the wrong story. Keep only ids that exactly match
 * an input item (or uniquely prefix-match one, expanded to the full id);
 * anything else is dropped from the bullet's id list. Also recover ids the
 * model stuffed into `[hex]` in the bullet text. */
export function sanitizeBulletIds(
  bullets: TldrBullet[],
  items: Pick<TldrItem, "id">[]
): TldrBullet[] {
  const ids = new Set(items.map((i) => i.id));
  const resolve = (id: string): string | null => {
    if (ids.has(id)) return id;
    const matches = items.filter((i) => i.id.startsWith(id));
    return matches.length === 1 ? matches[0].id : null;
  };
  return bullets.map((b) => {
    const merged = [...(b.item_ids ?? []), ...extractBracketItemIds(b.text)];
    const seen = new Set<string>();
    const item_ids: string[] = [];
    for (const raw of merged) {
      const id = resolve(raw);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      item_ids.push(id);
    }
    return { ...b, text: cleanBulletText(b.text), item_ids };
  });
}

function tldrPrompt(items: TldrItem[], bilingual: boolean): string {
  const n = Math.min(16, Math.max(1, items.length));
  const langs = bilingual
    ? "in both English and Vietnamese"
    : "in English only";
  const shape = bilingual
    ? '{"bullets_en":[{"emoji":"🧠","text":"...","item_ids":["..."]}],"bullets_vi":[{"emoji":"🧠","text":"...","item_ids":["..."]}]}'
    : '{"bullets_en":[{"emoji":"🧠","text":"...","item_ids":["..."]}],"bullets_vi":[]}';
  const viNote = bilingual
    ? `
Each Vietnamese bullet states exactly the facts of the English bullet with the same item_ids: every name, number, date, and hedge, and nothing more. Do not drop a name (a co-investor, a source outlet), and do not add an intensifier or a detail the English bullet lacks ("mạnh mẽ", "vừa", "trực tiếp"). Write it the way a Vietnamese tech journalist would say it, following the house style above, never word by word.
`
    : "";
  return `Summarize the following ${items.length} AI/tech news items into at most ${n} TL;DR digest bullets (one per distinct story), ${langs}. Each bullet must reference the item_ids (an array) it was derived from: most bullets summarize a single story, so item_ids has one id; when several items report the same story or theme, write ONE synthesizing bullet citing ALL of their ids instead of separate bullets.

Each bullet is a short digest, not an article: about 2 sentences or 180–240 characters (English and Vietnamese). State the what and the why (or who/impact); the why must come from the cited items. Keep named entities (models, labs, products) in the text. Do not pad with filler, and do not write a paragraph. Put story ids only in the item_ids array — never as [id] in the bullet text.

Give each bullet an "emoji": ONE emoji that fits that specific story (e.g. 💰 a funding round, ⚖️ a court ruling or law, 🔌 chips, 🤖 an agent launch, 🧠 a new model, 🔓 an open-source release, 🛡️ security). Pick it per story, not one for the whole digest; the same story uses the same emoji in both languages. Never put the emoji in the text.
${viNote}
${fenceUntrusted("untrusted_items", items)}

Respond with strict JSON only: ${shape}`;
}

/** A bullet repair needs one short call; skip it rather than eat the
 * budget the EN-only retry and the snapshot write depend on. */
const TLDR_REPAIR_MIN_MS = 30_000;
const TLDR_REPAIR_MAX_MS = 45_000;

/** One repair call for Vietnamese bullets the draft check flags (calques,
 * wrong magnitudes). A fixed bullet replaces the original only when it has
 * fewer issues; any failure keeps the originals. */
async function repairTldrViBullets(
  env: Env,
  bullets: TldrBullet[],
  items: TldrItem[],
  rules: KnowledgeRule[],
  system: string,
  timeoutMs: number
): Promise<{ bullets: TldrBullet[]; tokens: number }> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const sourceOf = (bullet: TldrBullet): string =>
    bullet.item_ids
      .map((id) => byId.get(id))
      .filter((item): item is TldrItem => Boolean(item))
      .map((item) => `${item.title}\n${item.summary ?? ""}`)
      .join("\n");
  const flagged = bullets
    .map((bullet, i) => ({
      i,
      text: bullet.text,
      fix: tldrBulletIssues(sourceOf(bullet), bullet.text, rules),
    }))
    .filter((entry) => entry.fix.length > 0);
  if (flagged.length === 0 || timeoutMs < TLDR_REPAIR_MIN_MS) {
    return { bullets, tokens: 0 };
  }
  try {
    const { content, tokens } = await callAnyrouter(
      env,
      [
        { role: "system", content: system },
        {
          role: "user",
          content: `Fix these Vietnamese TL;DR bullets. Each "fix" list names the rules a bullet broke. Change only what the fix list requires; keep every fact and the bullet's length.

${fenceUntrusted("untrusted_bullets", flagged)}

Respond with strict JSON only: {"bullets":[{"i":0,"text":"..."}]}`,
        },
      ],
      {
        json: true,
        modelSpec: env.ANYROUTER_TRANSLATE_MODEL,
        task: "tldr",
        timeoutMs: Math.min(timeoutMs, TLDR_REPAIR_MAX_MS),
        maxSliceMs: TRANSLATE_SLICE_MAX_MS,
        maxTokens: TRANSLATE_MAX_TOKENS,
        validate: (raw) =>
          Array.isArray(parseJson<{ bullets?: unknown }>(raw).bullets),
      }
    );
    const parsed = parseJson<{ bullets?: unknown }>(content).bullets;
    const out = [...bullets];
    for (const entry of Array.isArray(parsed) ? parsed : []) {
      const e = entry as { i?: unknown; text?: unknown };
      const i = Number(e.i);
      const was = flagged.find((f) => f.i === i);
      if (!was || typeof e.text !== "string" || !e.text.trim()) continue;
      const text = e.text.trim();
      if (
        acceptsRepair(
          [was.text],
          [text],
          was.fix.length,
          tldrBulletIssues(sourceOf(bullets[i]), text, rules).length
        )
      ) {
        out[i] = { ...bullets[i], text };
      }
    }
    return { bullets: out, tokens };
  } catch (error) {
    console.error("generateTldr VI bullet repair failed:", error);
    return { bullets, tokens: 0 };
  }
}

export async function generateTldr(
  env: Env,
  items: TldrItem[]
): Promise<TldrResult> {
  const ATTEMPTS = 2;
  let totalTokens = 0;
  let lastError: string | undefined;
  const deadline = Date.now() + TLDR_TIMEOUT_MS;
  const viSystem = await viSystemPrompt(
    env,
    VI_STYLE,
    items.map((item) => `${item.title}\n${item.summary ?? ""}`).join("\n")
  );
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    // First attempt: bilingual journalist restatement. Second attempt
    // drops VI so a timeout/starved-content failure still yields EN
    // bullets the digest can send (it already falls back to EN).
    const bilingual = attempt === 1;
    const timeoutMs = tldrAttemptTimeoutMs(
      deadline - Date.now(),
      ATTEMPTS - attempt + 1
    );
    if (timeoutMs <= 0) {
      lastError = `attempt ${attempt}/${ATTEMPTS} skipped: tldr budget spent`;
      break;
    }
    try {
      const { content: raw, tokens } = await callAnyrouter(
        env,
        bilingual
          ? [
              { role: "system", content: viSystem },
              { role: "user", content: tldrPrompt(items, true) },
            ]
          : [{ role: "user", content: tldrPrompt(items, false) }],
        {
          json: true,
          modelSpec: env.ANYROUTER_TLDR_MODEL,
          task: "tldr",
          timeoutMs,
          maxSliceMs: TLDR_SLICE_MAX_MS,
          firstTokenMs: TLDR_FIRST_TOKEN_MS,
          // Bilingual attempt: EN-only JSON is a miss so the next model
          // can still produce bullets_vi. EN-only is accepted on retry.
          accept: (content) => {
            try {
              const parsed = normalizeTldrResult(parseJson<unknown>(content));
              return bilingual
                ? parsed.bullets_vi.length > 0
                : parsed.bullets_en.length > 0;
            } catch {
              return false;
            }
          },
        }
      );
      totalTokens += tokens;
      const result = normalizeTldrResult(parseJson<unknown>(raw));
      if (result.bullets_en.length > 0 || result.bullets_vi.length > 0) {
        const repaired = await repairTldrViBullets(
          env,
          sanitizeBulletIds(result.bullets_vi, items),
          items,
          await loadActiveRules(env),
          viSystem,
          deadline - Date.now()
        );
        const grounded = groundTldrBullets(
          {
            en: sanitizeBulletIds(result.bullets_en, items),
            vi: repaired.bullets,
          },
          items
        );
        return {
          bullets_en: grounded.en,
          bullets_vi: grounded.vi,
          tokens: totalTokens + repaired.tokens,
        };
      }
      lastError = `attempt ${attempt}/${ATTEMPTS} returned no bullets`;
      console.error(`generateTldr ${lastError}`);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      console.error(
        `generateTldr attempt ${attempt}/${ATTEMPTS} failed:`,
        error
      );
    }
  }

  console.error(
    `generateTldr burned ${totalTokens} tokens with no result: ${lastError}`
  );
  return { ...EMPTY_TLDR, tokens: totalTokens, error: lastError };
}
