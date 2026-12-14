import { fetchWithApiKeys, parseApiKeys } from "./api-keys.js";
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

export const DANGLING_MERGE_KEY = "dangling-merge";

export const SITE_URL = "https://aidr.today";
const ISSUE_LABEL = "aidr-alert";
export const AIDR_REPO = "duyet/aidr";
export const ANYROUTER_REPO = "duyet/anyrouter";
export const MAX_GITHUB_WRITES_PER_RUN = 3;
const ISSUE_COMMENT_COOLDOWN_MS = 24 * 3600 * 1000;
const SUMMARY_HOUR_START = 9;
const SUMMARY_HOUR_END = 12;

const GITHUB_API = "https://api.github.com";
const TIMEOUT_MS = 10_000;

export interface ModelStat {
  model: string;
  total: number;
  failed: number;
  statuses: Record<string, number>;
}

export interface AlertContext {
  runId: string;
  nowMs: number;
  models: ModelStat[];
  telegramQuietHours: Record<string, number>;
}

export interface DailySummary {
  date: string;
  runsOk: number;
  runsFailed: number;
  itemsNew: number;
  telegramPosts: Record<string, number>;
  models: ModelStat[];
  warnings: Record<string, number>;
  viEnglish: ViEnglishTally;
}

export function runUrl(runId: string): string {
  return `${SITE_URL}/data?tab=runs&run=${encodeURIComponent(runId)}`;
}

function isLlmIssue(issue: HealthIssue): boolean {
  return issue.key.startsWith("llm");
}

export function routeRepo(issue: HealthIssue): string {
  return isLlmIssue(issue) ? ANYROUTER_REPO : AIDR_REPO;
}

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
  } catch {}
}

export async function ownerDmError(res: Response): Promise<string> {
  let description = "";
  try {
    const body = (await res.json()) as { description?: unknown } | null;
    if (typeof body?.description === "string") description = body.description;
  } catch {}
  const head = `owner DM HTTP ${res.status}${description ? `: ${description}` : ""}`;
  if (/USER_BOT_TO_BOT_DISABLED/i.test(description)) {
    return `${head} (TELEGRAM_OWNER_CHAT_ID is a bot account: set it to your own user id, from @userinfobot)`;
  }
  const unreachable = res.status === 403 || /chat not found/i.test(description);
  return unreachable
    ? `${head} (bot cannot reach TELEGRAM_OWNER_CHAT_ID: open the bot and press Start, or fix the chat id)`
    : head;
}

function isValidOwnerChatId(chatId: string): boolean {
  return /^\d+$/.test(chatId);
}

const rejectedChatIds = new Set<string>();

export function resetOwnerDmRejections(): void {
  rejectedChatIds.clear();
}

type OwnerDmOutcome = "sent" | "rejected" | "failed";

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

export async function github<T>(
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const send = (key?: string) =>
    fetch(`${GITHUB_API}${path}`, {
      method,
      headers: {
        ...(key ? { authorization: `Bearer ${key}` } : {}),
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "aidr-health",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  const keys = parseApiKeys(token, "GITHUB_ALERT_TOKEN");
  const res =
    keys.length > 0
      ? await fetchWithApiKeys("github", keys, send)
      : await send();
  if (!res.ok) throw new Error(`GitHub ${method} ${path} HTTP ${res.status}`);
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
