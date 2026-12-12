import { reportPipelineException } from "./bugsink.js";
import { CLUSTER_GATE_KEY_PREFIX } from "./cluster-gate.js";
import { DAILY_REEL_DISPATCH_ALERT_KEY } from "./daily-reel-dispatch.js";
import { DAY_VIDEO_ALERT_KEY } from "./day-video-watchdog.js";
import type { HealthIssue, PriorRun } from "./health.js";
import { IMAGE_COVERAGE_KEY_PREFIX } from "./image-coverage.js";
import { escapeHtml } from "./notify/telegram.js";
import {
  VI_ENGLISH_KEY_PREFIX,
  type ViEnglishTally,
  viEnglishLines,
} from "./translation-english.js";
import type { Env } from "./types.js";

/**
 * Owner-facing side of the health check: a Telegram DM to the owner and
 * GitHub issues for alerts that need a human. Both are optional and off
 * unless `TELEGRAM_OWNER_CHAT_ID` / `GITHUB_ALERT_TOKEN` are set. Every call
 * here runs inside the durable `health-check` step and never throws: a
 * Telegram or GitHub error is logged and reported, the run carries on.
 */

/** A merged row that points at no item (#791); raised by dangling-merges.ts. */
export const DANGLING_MERGE_KEY = "dangling-merge";

export const SITE_URL = "https://aidr.today";
const ISSUE_LABEL = "aidr-alert";
export const AIDR_REPO = "duyet/aidr";
export const ANYROUTER_REPO = "duyet/anyrouter";
/** Issues created plus comments added, per run. */
export const MAX_GITHUB_WRITES_PER_RUN = 3;
/** An open issue gets at most one comment in this window. */
const ISSUE_COMMENT_COOLDOWN_MS = 24 * 3600 * 1000;
/** Local hours [start, end) in which the daily summary may go out. The
 *  end stays inside the health history window (12 runs) so a later run
 *  still sees the day's `daily-summary:<date>` key. */
const SUMMARY_HOUR_START = 9;
const SUMMARY_HOUR_END = 12;

const GITHUB_API = "https://api.github.com";
const TIMEOUT_MS = 10_000;

export interface ModelStat {
  model: string;
  total: number;
  failed: number;
  /** HTTP status, else error code, of failed attempts -> count. */
  statuses: Record<string, number>;
}

export interface AlertContext {
  runId: string;
  nowMs: number;
  models: ModelStat[];
  /** Hours since the newest post, per Telegram channel. */
  telegramQuietHours: Record<string, number>;
}

export interface DailySummary {
  date: string;
  runsOk: number;
  runsFailed: number;
  itemsNew: number;
  telegramPosts: Record<string, number>;
  models: ModelStat[];
  /** Alert key -> runs that raised it. */
  warnings: Record<string, number>;
  /** EN→VI rows per model and how many kept English. */
  viEnglish: ViEnglishTally;
}

export function runUrl(runId: string): string {
  return `${SITE_URL}/data?tab=runs&run=${encodeURIComponent(runId)}`;
}

/** LLM/provider failures belong to the router repo; the rest to aidr. */
function isLlmIssue(issue: HealthIssue): boolean {
  return issue.key.startsWith("llm");
}

export function routeRepo(issue: HealthIssue): string {
  return isLlmIssue(issue) ? ANYROUTER_REPO : AIDR_REPO;
}

/** The model with the most failures (ties: first seen). */
function worstModel(models: ModelStat[]): ModelStat | null {
  let worst: ModelStat | null = null;
  for (const m of models) {
    if (m.failed > 0 && (!worst || m.failed > worst.failed)) worst = m;
  }
  return worst;
}

function topStatus(m: ModelStat): string {
  let best = "error";
  let n = 0;
  for (const [status, count] of Object.entries(m.statuses)) {
    if (count > n) {
      best = status;
      n = count;
    }
  }
  return best;
}

/** Stable per-problem id used to find an existing open issue. */
export function fingerprint(issue: HealthIssue, ctx: AlertContext): string {
  if (isLlmIssue(issue)) {
    const worst = worstModel(issue.models ?? ctx.models);
    if (worst) return `llm:model=${worst.model}:status=${topStatus(worst)}`;
    return `llm:${issue.key}`;
  }
  return `aidr:${issue.key}`;
}

function pct(ok: number, total: number): string {
  return total > 0 ? `${Math.round((ok / total) * 100)}%` : "n/a";
}

function modelLines(models: ModelStat[]): string[] {
  return models.map(
    (m) =>
      `${m.model}: ${m.total - m.failed}/${m.total} ok${
        m.failed > 0
          ? ` (${Object.entries(m.statuses)
              .map(([s, c]) => `${s}×${c}`)
              .join(", ")})`
          : ""
      }`
  );
}

/** Evidence lines for one issue, shared by the DM and the issue body. */
export function issueEvidence(issue: HealthIssue, ctx: AlertContext): string[] {
  if (issue.evidence) return issue.evidence;
  if (isLlmIssue(issue)) return modelLines(issue.models ?? ctx.models);
  if (issue.key.startsWith("telegram-quiet:")) {
    const channel = issue.key.slice("telegram-quiet:".length);
    const hours = ctx.telegramQuietHours[channel];
    return hours === undefined ? [] : [`${channel}: ${hours}h since last post`];
  }
  return [];
}

function suggestion(issue: HealthIssue): string {
  if (isLlmIssue(issue))
    return "Check the failing model/provider in AnyRouter (status, key, quota) and drop it from the chain if it stays down.";
  if (issue.key.startsWith("telegram-quiet:"))
    return "Check notify reasons on the run page and the bot's rights in the channel.";
  if (issue.key === DAY_VIDEO_ALERT_KEY)
    return "Run the rerun command above. Every step checks what is already posted, so it only fills the gaps.";
  if (issue.key === DAILY_REEL_DISPATCH_ALERT_KEY)
    return "Give GITHUB_ALERT_TOKEN Actions read and write on the repo, or start the run by hand with the command above.";
  if (issue.key.startsWith(CLUSTER_GATE_KEY_PREFIX))
    return "Search the Worker logs for `cluster gate:` to see the rejected links. If the model keeps linking unrelated stories, re-run the cluster gold set (scripts/cluster-gold-eval.ts) and move it down ANYROUTER_MODEL in wrangler.toml.";
  if (issue.key.startsWith(VI_ENGLISH_KEY_PREFIX))
    return "Read that model's recent Vietnamese titles and summaries. If it keeps English, move it down ANYROUTER_TRANSLATE_MODEL in wrangler.toml.";
  if (issue.key.startsWith(IMAGE_COVERAGE_KEY_PREFIX))
    return "Open a recent story of that source and check its page for an og:image or lead picture. If the page still has one, the extractor in worker/media.ts or the fetch is missing it.";
  if (issue.key === DANGLING_MERGE_KEY)
    return "Run `unmerge --dangling` as a dry run to see the rows. The cluster merge wrote an id outside its request: check `normalizeClusters` and the cluster prompt aliases.";
  if (issue.key === "tldr-failing")
    return "Open the TL;DR step on the run page and check the tldr LLM chain.";
  return "Open the run page and check the failed step's reason.";
}

export function formatAlertDm(
  issues: HealthIssue[],
  ctx: AlertContext,
  issueUrls: Record<string, string> = {}
): string {
  const lines = [
    `<b>AI;DR needs help</b> (${issues.length} alert${issues.length === 1 ? "" : "s"})`,
  ];
  for (const issue of issues) {
    lines.push(
      "",
      `• <b>${escapeHtml(issue.title)}</b>: ${escapeHtml(issue.detail)}`
    );
    for (const e of issueEvidence(issue, ctx)) lines.push(`  ${escapeHtml(e)}`);
    const url = issueUrls[issue.key];
    if (url) lines.push(`  Issue: ${escapeHtml(url)}`);
  }
  lines.push("", `Run ${escapeHtml(ctx.runId)}`, escapeHtml(runUrl(ctx.runId)));
  return lines.join("\n");
}

export function formatDailySummary(s: DailySummary): string {
  const lines = [
    `<b>AI;DR daily health</b> ${escapeHtml(s.date)}`,
    `Runs 24h: ${s.runsOk} ok, ${s.runsFailed} failed`,
    `New items: ${s.itemsNew}`,
  ];
  const posts = Object.entries(s.telegramPosts);
  lines.push(
    `Telegram posts: ${
      posts.length
        ? posts.map(([c, n]) => `${escapeHtml(c)} ${n}`).join(", ")
        : "none"
    }`
  );
  if (s.models.length) {
    lines.push("LLM success:");
    for (const m of s.models) {
      lines.push(
        `  ${escapeHtml(m.model)}: ${pct(m.total - m.failed, m.total)} (${m.total - m.failed}/${m.total})`
      );
    }
  }
  const viEnglish = viEnglishLines(s.viEnglish);
  if (viEnglish.length) {
    lines.push("VI rows left in English:");
    for (const line of viEnglish) lines.push(`  ${escapeHtml(line)}`);
  }
  const warnings = Object.entries(s.warnings)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  lines.push(
    warnings.length
      ? `Top warnings: ${warnings.map(([k, n]) => `${escapeHtml(k)} ×${n}`).join(", ")}`
      : "Top warnings: none"
  );
  return lines.join("\n");
}

function issueTitle(issue: HealthIssue, fp: string): string {
  return `[${ISSUE_LABEL}] ${issue.title} (${fp})`;
}

function marker(fp: string): string {
  return `<!-- ${ISSUE_LABEL}:${fp} -->`;
}

/** Markdown issue/comment body. Holds only counts, names and links. */
export function buildIssueBody(
  issue: HealthIssue,
  ctx: AlertContext,
  fp: string
): string {
  const at = new Date(ctx.nowMs).toISOString();
  const rows = isLlmIssue(issue)
    ? [
        "| Model | OK | Total | Failed statuses |",
        "| --- | --- | --- | --- |",
        ...(issue.models ?? ctx.models).map(
          (m) =>
            `| ${m.model} | ${m.total - m.failed} | ${m.total} | ${
              Object.entries(m.statuses)
                .map(([s, c]) => `${s}×${c}`)
                .join(", ") || "-"
            } |`
        ),
      ]
    : [
        "| Check | Detail |",
        "| --- | --- |",
        `| ${issue.key} | ${issue.detail.replace(/\|/g, "\\|")} |`,
        ...issueEvidence(issue, ctx).map((e) => `| evidence | ${e} |`),
      ];
  return [
    marker(fp),
    `**${issue.title}** (${issue.severity})`,
    "",
    issue.detail,
    "",
    ...rows,
    "",
    `- Window: the hourly run at ${at}${isLlmIssue(issue) ? " (LLM attempts of this run)" : ""}`,
    `- Run: ${runUrl(ctx.runId)}`,
    `- Fingerprint: \`${fp}\``,
    `- Next step: ${suggestion(issue)}`,
    "",
    "_Filed by the aidr health check._",
  ].join("\n");
}

async function reportSideEffectError(what: string, error: unknown) {
  console.error(`${what} failed:`, error);
  try {
    await reportPipelineException(error, { step: "health-check", kind: what });
  } catch {
    // reporting is best-effort
  }
}

/**
 * Error text for a rejected owner DM. Telegram's `description` says why (a
 * bare status does not). A 400 "chat not found" or a 403 means the current
 * bot cannot reach TELEGRAM_OWNER_CHAT_ID: the owner never pressed Start in
 * this bot (common right after TELEGRAM_BOT_TOKEN changes bots), blocked it,
 * or the id is wrong. Resending the same request cannot fix that.
 */
export async function ownerDmError(res: Response): Promise<string> {
  let description = "";
  try {
    const body = (await res.json()) as { description?: unknown } | null;
    if (typeof body?.description === "string") description = body.description;
  } catch {
    // Not JSON: the status alone is all there is.
  }
  const head = `owner DM HTTP ${res.status}${description ? `: ${description}` : ""}`;
  if (/USER_BOT_TO_BOT_DISABLED/i.test(description)) {
    return `${head} (TELEGRAM_OWNER_CHAT_ID is a bot account: set it to your own user id, from @userinfobot)`;
  }
  const unreachable = res.status === 403 || /chat not found/i.test(description);
  return unreachable
    ? `${head} (bot cannot reach TELEGRAM_OWNER_CHAT_ID: open the bot and press Start, or fix the chat id)`
    : head;
}

/**
 * A Telegram user id: positive digits. Owner DMs carry subscriber emails, and
 * the other shapes Telegram takes (`@name`, negative group and channel ids)
 * post where other people read, so they are refused, never sent.
 */
function isValidOwnerChatId(chatId: string): boolean {
  return /^\d+$/.test(chatId);
}

/**
 * Chat ids Telegram refused permanently in this isolate. A bad
 * TELEGRAM_OWNER_CHAT_ID stays bad until a human changes the secret, so
 * later DMs in the same isolate skip the call instead of failing again.
 */
const rejectedChatIds = new Set<string>();

/** Test hook: forget remembered rejections. */
export function resetOwnerDmRejections(): void {
  rejectedChatIds.clear();
}

/**
 * `sent`: delivered. `rejected`: Telegram refused it with a 4xx (not 429),
 * so the same DM will be refused again until a human fixes the bot or chat.
 * `failed`: not configured, or a transient error (timeout, 429, 5xx).
 */
type OwnerDmOutcome = "sent" | "rejected" | "failed";

/**
 * The only path to the owner's private chat, for health alerts and
 * new-subscriber pings (which carry the subscriber's email). `env` is narrowed
 * so this cannot read the public channel ids, and with no owner chat set
 * nothing is sent.
 */
export async function sendOwnerDm(
  env: Pick<Env, "TELEGRAM_BOT_TOKEN" | "TELEGRAM_OWNER_CHAT_ID">,
  text: string
): Promise<OwnerDmOutcome> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_OWNER_CHAT_ID;
  if (!token || !chatId) return "failed";
  if (rejectedChatIds.has(chatId) || !isValidOwnerChatId(chatId)) {
    if (!rejectedChatIds.has(chatId)) {
      rejectedChatIds.add(chatId);
      console.warn(
        "owner DM skipped: TELEGRAM_OWNER_CHAT_ID is not a Telegram user id (a channel, group or malformed id; get yours from @userinfobot)"
      );
    }
    return "rejected";
  }
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      const message = await ownerDmError(res);
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        // Config error (bot id, chat not found, blocked): a human must fix the
        // secret, so warn once and stop retrying instead of raising an issue.
        rejectedChatIds.add(chatId);
        console.warn(message);
        return "rejected";
      }
      throw new Error(message);
    }
    return "sent";
  } catch (error) {
    await reportSideEffectError("owner-dm", error);
    return "failed";
  }
}

/** GitHub REST call. Without a token it reads public data, rate-limited. */
export async function github<T>(
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "aidr-health",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`GitHub ${method} ${path} HTTP ${res.status}`);
  // A workflow dispatch answers 204 with no body.
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

interface GhIssue {
  number: number;
  html_url: string;
  title: string;
  body?: string | null;
  pull_request?: unknown;
}

interface GhComment {
  body?: string | null;
}

/**
 * Create or update one GitHub issue per alert. Returns alert key -> issue
 * URL for the ones that were filed or already open. Without
 * `GITHUB_ALERT_TOKEN` it files nothing and the Telegram DM is the only
 * report; it says so once per call (one call per run), not once per alert.
 */
export async function fileGithubIssues(
  env: Pick<Env, "GITHUB_ALERT_TOKEN">,
  issues: HealthIssue[],
  ctx: AlertContext
): Promise<Record<string, string>> {
  const token = env.GITHUB_ALERT_TOKEN;
  const urls: Record<string, string> = {};
  if (issues.length === 0) return urls;
  if (!token) {
    console.warn(
      `owner-alert: GITHUB_ALERT_TOKEN is not set, no GitHub issue filed for ${issues.map((i) => i.key).join(", ")}`
    );
    return urls;
  }
  const openByRepo = new Map<string, GhIssue[]>();
  let writes = 0;
  for (const issue of issues) {
    if (writes >= MAX_GITHUB_WRITES_PER_RUN) break;
    const repo = routeRepo(issue);
    const fp = fingerprint(issue, ctx);
    try {
      let open = openByRepo.get(repo);
      if (!open) {
        open = await github<GhIssue[]>(
          token,
          "GET",
          `/repos/${repo}/issues?state=open&labels=${ISSUE_LABEL}&per_page=100`
        );
        openByRepo.set(repo, open);
      }
      const existing = open.find(
        (i) =>
          !i.pull_request &&
          (i.body?.includes(marker(fp)) || i.title.includes(`(${fp})`))
      );
      const body = buildIssueBody(issue, ctx, fp);
      if (existing) {
        urls[issue.key] = existing.html_url;
        const since = new Date(
          ctx.nowMs - ISSUE_COMMENT_COOLDOWN_MS
        ).toISOString();
        const recent = await github<GhComment[]>(
          token,
          "GET",
          `/repos/${repo}/issues/${existing.number}/comments?since=${since}&per_page=100`
        );
        if (recent.some((c) => c.body?.includes(marker(fp)))) continue;
        writes++;
        await github(
          token,
          "POST",
          `/repos/${repo}/issues/${existing.number}/comments`,
          { body }
        );
        continue;
      }
      writes++;
      const created = await github<GhIssue>(
        token,
        "POST",
        `/repos/${repo}/issues`,
        {
          title: issueTitle(issue, fp),
          body,
          labels: [ISSUE_LABEL],
        }
      );
      urls[issue.key] = created.html_url;
      open.push(created);
    } catch (error) {
      await reportSideEffectError("github-issue", error);
    }
  }
  return urls;
}

/** Alert DM + issues for freshly fired (post-cooldown) alerts. Never throws. */
export async function notifyOwner(
  env: Pick<
    Env,
    "TELEGRAM_BOT_TOKEN" | "TELEGRAM_OWNER_CHAT_ID" | "GITHUB_ALERT_TOKEN"
  >,
  issues: HealthIssue[],
  ctx: AlertContext
): Promise<void> {
  if (issues.length === 0) return;
  try {
    const urls = await fileGithubIssues(env, issues, ctx);
    await sendOwnerDm(env, formatAlertDm(issues, ctx, urls));
  } catch (error) {
    await reportSideEffectError("owner-alert", error);
  }
}

export function dailySummaryKey(date: string): string {
  return `daily-summary:${date}`;
}

export function shouldSendDailySummary(
  localHour: number,
  date: string,
  history: PriorRun[]
): boolean {
  if (localHour < SUMMARY_HOUR_START || localHour >= SUMMARY_HOUR_END)
    return false;
  const key = dailySummaryKey(date);
  return !history.some((run) => run.alerts.includes(key));
}
