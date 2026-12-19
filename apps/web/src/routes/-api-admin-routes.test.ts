import { afterEach, describe, expect, it, vi } from "vitest";

const echo = vi.hoisted(
  () => (fn: string) =>
    vi.fn(async (_env: unknown, ...args: unknown[]) => ({ fn, args }))
);

vi.mock("../../worker/admin/handlers/ingest.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/ingest.js")>()),
  backfillTags: echo("backfillTags"),
  previewRanking: echo("previewRanking"),
  reprocessToday: echo("reprocessToday"),
  triggerIngest: echo("triggerIngest"),
}));
vi.mock("../../worker/admin/handlers/models.js", () => ({
  backfillModelHistory: echo("backfillModelHistory"),
  reclassifyModels: echo("reclassifyModels"),
}));
vi.mock("../../worker/admin/handlers/papers.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/papers.js")>()),
  backfillPaperModelLinks: echo("backfillPaperModelLinks"),
  backfillPapers: echo("backfillPapers"),
}));
vi.mock("../../worker/admin/handlers/unmerge.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/unmerge.js")>()),
  checkDanglingUnmerge: echo("checkDanglingUnmerge"),
  undoUnmerge: echo("undoUnmerge"),
  unmergeItems: echo("unmergeItems"),
}));
vi.mock("../../worker/admin/handlers/moderation.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/moderation.js")>()),
  decideSubmission: echo("decideSubmission"),
  decideSuggestion: echo("decideSuggestion"),
  decideTranslationKnowledge: echo("decideTranslationKnowledge"),
  listPendingSubmissions: echo("listPendingSubmissions"),
  listPendingSuggestions: echo("listPendingSuggestions"),
  listTranslationKnowledge: echo("listTranslationKnowledge"),
}));
vi.mock("../../worker/admin/handlers/day-video.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/day-video.js")>()),
  deleteDayVideo: echo("deleteDayVideo"),
  recordDayVideoPost: echo("recordDayVideoPost"),
  sendDayVideoTelegram: echo("sendDayVideoTelegram"),
  setDayVideo: echo("setDayVideo"),
}));
vi.mock("../../worker/admin/handlers/sources.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/sources.js")>()),
  deleteSource: echo("deleteSource"),
  listSources: echo("listSources"),
  upsertSource: echo("upsertSource"),
}));
vi.mock("../../worker/admin/handlers/status.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/status.js")>()),
  getDiagnostics: echo("getDiagnostics"),
  getLlmCalls: echo("getLlmCalls"),
  getStatus: echo("getStatus"),
  listAudit: echo("listAudit"),
  listNotifications: echo("listNotifications"),
}));
vi.mock("../../worker/admin/handlers/inbox.js", () => ({
  listInboundEmails: echo("listInboundEmails"),
}));
vi.mock("../../worker/admin/handlers/items.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/items.js")>()),
  listItems: echo("listItems"),
  pushItems: echo("pushItems"),
  updateItem: echo("updateItem"),
}));
vi.mock("../../worker/admin/handlers/tldr.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/tldr.js")>()),
  previewTldr: echo("previewTldr"),
  regenerateTldr: echo("regenerateTldr"),
}));
vi.mock("../../worker/admin/handlers/captions.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/admin/handlers/captions.js")>()),
  retryTelegramDigest: echo("retryTelegramDigest"),
  reviseStoryCaption: echo("reviseStoryCaption"),
}));
vi.mock("../../worker/clerk-users.js", () => ({
  backfillClerkUsers: vi.fn(async () => ({
    status: "ok",
    fn: "backfillClerkUsers",
  })),
}));
vi.mock("../../worker/client-usage.js", () => ({
  fetchClientUsage: echo("fetchClientUsage"),
}));
vi.mock("../../worker/ios-store-stats.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/ios-store-stats.js")>()),
  listStoreStats: echo("listStoreStats"),
  upsertStoreStats: echo("upsertStoreStats"),
}));
vi.mock("../../worker/admin/handlers/push.js", () => ({
  probePush: echo("probePush"),
}));
vi.mock("../../worker/user-stats.js", () => ({
  userStats: echo("userStats"),
}));
vi.mock("../../worker/ga4/insights.js", () => ({
  syncGa4Insights: echo("syncGa4Insights"),
}));
vi.mock("../../worker/jev-panel/audit.js", () => ({
  listJevPanelVerdicts: echo("listJevPanelVerdicts"),
  overrideJevPanelVerdict: vi.fn(async (_env: unknown, ...args: unknown[]) => ({
    ok: true,
    fn: "overrideJevPanelVerdict",
    args,
  })),
}));
vi.mock("../../worker/mail/campaigns.js", async (orig) => ({
  ...(await orig<typeof import("../../worker/mail/campaigns.js")>()),
  getCampaign: echo("getCampaign"),
  listCampaigns: echo("listCampaigns"),
  listSubscribers: echo("listSubscribers"),
  listTemplates: echo("listTemplates"),
  previewCampaign: vi.fn((...args: unknown[]) => ({
    fn: "previewCampaign",
    args,
  })),
  saveCampaign: echo("saveCampaign"),
  sendCampaign: echo("sendCampaign"),
  upsertTemplate: echo("upsertTemplate"),
  wrapCampaign: echo("wrapCampaign"),
}));
vi.mock("../../worker/mail/content.js", () => ({
  listMailContent: echo("listMailContent"),
}));
vi.mock("../../worker/mail/feedback.js", () => ({
  feedbackCounts: echo("feedbackCounts"),
}));
vi.mock("../../worker/reader-reports.js", () => ({
  listReaderReports: echo("listReaderReports"),
  decideReaderReports: echo("decideReaderReports"),
}));
vi.mock("../../worker/review-agent/actions.js", () => ({
  listAgentReview: echo("listAgentReview"),
  startAgentRun: echo("startAgentRun"),
  finishAgentRun: echo("finishAgentRun"),
  proposeFix: echo("proposeFix"),
  applyFix: echo("applyFix"),
  undoFix: echo("undoFix"),
}));
vi.mock("../../worker/summary-lengths/regenerate.js", () => ({
  regenerateSummary: echo("regenerateSummary"),
}));
vi.mock("../../worker/mail/preview.js", () => ({
  renderDigestPreview: vi.fn(async (_env: unknown, params: URLSearchParams) =>
    Response.json({ fn: "renderDigestPreview", args: [params.toString()] })
  ),
}));
vi.mock("../../worker/notify/index.js", () => ({
  previewDigest: echo("previewDigest"),
}));
vi.mock("../../worker/notify/iv-gate.js", () => ({
  ivFieldGateForOperator: echo("ivFieldGateForOperator"),
}));
vi.mock("../../worker/subscribe/send.js", () => ({
  previewDigestEmail: echo("previewDigestEmail"),
}));
vi.mock("../../worker/translation-review-queue.js", () => ({
  listTranslationReviewQueue: echo("listTranslationReviewQueue"),
  resolveTranslationReview: vi.fn(
    async (_env: unknown, ...args: unknown[]) => ({
      ok: true,
      fn: "resolveTranslationReview",
      args,
    })
  ),
}));
vi.mock("../lib/og-cards", async (orig) => ({
  ...(await orig<typeof import("../lib/og-cards")>()),
  ackOgCards: vi.fn(async (_db: unknown, acks: unknown) => ({
    fn: "ackOgCards",
    acks,
  })),
  listOgCardCandidates: vi.fn(
    async (_db: unknown, opts: { limit: number }) => ({
      fn: "listOgCardCandidates",
      limit: opts.limit,
    })
  ),
  storeOgCard: vi.fn(async (_r2: unknown, a: string, b: string) =>
    Response.json({ fn: "storeOgCard", args: [a, b] })
  ),
}));

vi.mock("../lib/story-thumb", async (orig) => ({
  ...(await orig<typeof import("../lib/story-thumb")>()),
  storeStoryThumb: vi.fn(async (_db: unknown, _r2: unknown, id: string) =>
    Response.json({ fn: "storeStoryThumb", args: [id] })
  ),
}));

const handlers = {
  ...(await import("../../worker/admin/handlers/common.js")),
  ...(await import("../../worker/admin/handlers/inbox.js")),
  ...(await import("../../worker/admin/handlers/items.js")),
  ...(await import("../../worker/admin/handlers/sources.js")),
  ...(await import("../../worker/admin/handlers/ingest.js")),
  ...(await import("../../worker/admin/handlers/unmerge.js")),
  ...(await import("../../worker/admin/handlers/tldr.js")),
  ...(await import("../../worker/admin/handlers/status.js")),
  ...(await import("../../worker/admin/handlers/captions.js")),
  ...(await import("../../worker/admin/handlers/moderation.js")),
  ...(await import("../../worker/admin/handlers/day-video.js")),
};
const { Route } = await import("./api/admin.$");
const { ADMIN_ROUTES, matchAdminRoute } = await import(
  "../../worker/admin/routes.js"
);

type Method = "GET" | "POST" | "PUT" | "DELETE";
type Handler = (args: {
  request: Request;
  params: { _splat: string };
  context: unknown;
}) => Promise<Response>;

const routeHandlers = (
  Route as unknown as {
    options: { server: { handlers: Record<Method, Handler> } };
  }
).options.server.handlers;

const TOKEN = ["admin", "routes", "test"].join("-");

interface Call {
  method: Method;
  path: string;
  query?: string;
  body?: unknown;
  rawBody?: string;
  auth?: boolean;
}

async function call({
  method,
  path,
  query = "",
  body,
  rawBody,
  auth = true,
}: Call) {
  const headers = new Headers();
  if (auth) headers.set("authorization", `Bearer ${TOKEN}`);
  const text =
    rawBody ?? (body === undefined ? undefined : JSON.stringify(body));
  const request = new Request(`https://aidr.today/api/admin/${path}${query}`, {
    method,
    headers,
    body: text,
  });
  const env = {
    DB: {
      prepare() {
        throw new Error("no D1 in this test");
      },
    },
    NEWS_ADMIN_TOKEN: TOKEN,
    OG_CACHE: {},
  };
  const res = await routeHandlers[method]({
    request,
    params: { _splat: path },
    context: { cloudflare: { env } },
  });
  return {
    status: res.status,
    cache: res.headers.get("cache-control"),
    body: await res.json(),
  };
}

const DATE = "2026-01-02";

afterEach(() => {
  vi.clearAllMocks();
});

const ROWS: [Call, number, unknown][] = [
  [
    { method: "POST", path: "push/probe", body: { install_id: "i" } },
    200,
    { fn: "probePush", args: [{ install_id: "i" }, "admin-token"] },
  ],
  [
    { method: "POST", path: "push/probe", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [{ method: "GET", path: "me", auth: false }, 200, { admin: false }],
  [{ method: "GET", path: "me" }, 200, { admin: true }],
  [{ method: "POST", path: "me" }, 404, { error: "not found" }],
  [{ method: "GET", path: "nope" }, 404, { error: "not found" }],
  [
    { method: "GET", path: "og-cards/candidates", query: "?limit=5" },
    200,
    { rows: { fn: "listOgCardCandidates", limit: 5 } },
  ],
  [
    { method: "GET", path: "og-cards/candidates" },
    200,
    { rows: { fn: "listOgCardCandidates", limit: 200 } },
  ],
  [
    { method: "PUT", path: "og-cards/abc/en" },
    200,
    { fn: "storeOgCard", args: ["abc", "en"] },
  ],
  [
    { method: "PUT", path: "thumbs/abc" },
    200,
    { fn: "storeStoryThumb", args: ["abc"] },
  ],
  [
    { method: "POST", path: "og-cards/ack", body: { cards: [] } },
    200,
    { acked: { fn: "ackOgCards", acks: [] } },
  ],
  [
    { method: "POST", path: "og-cards/ack", body: { cards: "x" } },
    400,
    { error: "invalid cards" },
  ],
  [
    { method: "POST", path: "og-cards/ack", rawBody: "{" },
    400,
    { error: "invalid cards" },
  ],
  [
    { method: "GET", path: "translation-reviews", query: "?limit=7" },
    200,
    { fn: "listTranslationReviewQueue", args: [7] },
  ],
  [
    { method: "GET", path: "translation-reviews" },
    200,
    { fn: "listTranslationReviewQueue", args: [50] },
  ],
  [
    {
      method: "POST",
      path: "translation-reviews/a%20b/resolve",
      body: { action: "retry", note: "n" },
    },
    200,
    {
      ok: true,
      fn: "resolveTranslationReview",
      args: [
        { attemptId: "a b", action: "retry", actor: "admin-token", note: "n" },
      ],
    },
  ],
  [
    {
      method: "POST",
      path: "translation-reviews/a/resolve",
      body: { action: "accept_original", note: "" },
    },
    200,
    {
      ok: true,
      fn: "resolveTranslationReview",
      args: [
        {
          attemptId: "a",
          action: "accept_original",
          actor: "admin-token",
          note: "",
        },
      ],
    },
  ],
  [
    {
      method: "POST",
      path: "translation-reviews/a/resolve",
      body: { action: "drop", note: "n" },
    },
    400,
    { error: "attempt id, action, and note are required" },
  ],
  [
    {
      method: "POST",
      path: "translation-reviews/a/resolve",
      body: { action: "retry" },
    },
    400,
    { error: "attempt id, action, and note are required" },
  ],
  [
    {
      method: "POST",
      path: "translation-reviews/%E0%A4/resolve",
      body: { action: "retry", note: "n" },
    },
    400,
    { error: "invalid attempt id" },
  ],
  [
    { method: "POST", path: "translation-reviews/a/resolve", body: [1] },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "POST", path: "translation-reviews/a/resolve", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "POST", path: "items", body: { id: "i1", action: "reject" } },
    200,
    { fn: "updateItem", args: [{ id: "i1", action: "reject" }, "admin-token"] },
  ],
  [
    {
      method: "POST",
      path: "items",
      body: [{ url: "https://e.x/a", title: "A" }],
    },
    200,
    {
      fn: "pushItems",
      args: [[{ url: "https://e.x/a", title: "A" }], "admin-token"],
    },
  ],
  [
    {
      method: "POST",
      path: "items",
      body: { url: "https://e.x/a", title: "A" },
    },
    200,
    {
      fn: "pushItems",
      args: [{ url: "https://e.x/a", title: "A" }, "admin-token"],
    },
  ],
  [
    { method: "POST", path: "items", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [{ method: "GET", path: "sources" }, 200, { fn: "listSources", args: [] }],
  [
    {
      method: "PUT",
      path: "sources/s1",
      body: { name: "S", type: "push", id: "other" },
    },
    200,
    {
      fn: "upsertSource",
      args: ["s1", { name: "S", type: "push", id: "other" }, "admin-token"],
    },
  ],
  [
    { method: "PUT", path: "sources//s1", body: null },
    200,
    { fn: "upsertSource", args: ["s1", null, "admin-token"] },
  ],
  [
    { method: "PUT", path: "sources/s1", rawBody: "nope" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "DELETE", path: "sources/s1" },
    200,
    { fn: "deleteSource", args: ["s1", "admin-token"] },
  ],
  [
    {
      method: "PUT",
      path: `day-videos/${DATE}`,
      body: { video: "abcdefghijk", lang: "vi" },
    },
    200,
    {
      fn: "setDayVideo",
      args: ["2026-01-02", { video: "abcdefghijk", lang: "vi" }, "admin-token"],
    },
  ],
  [
    { method: "PUT", path: `day-videos/${DATE}`, rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "DELETE", path: `day-videos/${DATE}` },
    200,
    { fn: "deleteDayVideo", args: ["2026-01-02", null] },
  ],
  [
    { method: "DELETE", path: `day-videos/${DATE}`, query: "?lang=vi" },
    200,
    { fn: "deleteDayVideo", args: ["2026-01-02", "vi"] },
  ],
  [
    {
      method: "POST",
      path: `day-videos/${DATE}/telegram`,
      body: { lang: "en", chat_id: "@x" },
    },
    200,
    {
      fn: "sendDayVideoTelegram",
      args: ["2026-01-02", { lang: "en", chat_id: "@x" }],
    },
  ],
  [
    {
      method: "PUT",
      path: `day-videos/${DATE}/posts`,
      body: { channel: "telegram-en", ref: "r" },
    },
    200,
    {
      fn: "recordDayVideoPost",
      args: ["2026-01-02", { channel: "telegram-en", ref: "r" }],
    },
  ],
  [
    { method: "POST", path: "content/changed", body: { bump: false } },
    200,
    { version: null, purged: false },
  ],
  [
    { method: "POST", path: "content/changed", body: [] },
    400,
    { error: "body must be a JSON object" },
  ],
  [
    { method: "POST", path: "ingest" },
    200,
    { fn: "triggerIngest", args: [{}] },
  ],
  [
    {
      method: "POST",
      path: "ingest",
      query: "?force=1",
      body: { dryRun: true, force: false, steps: ["fetch"] },
    },
    200,
    {
      fn: "triggerIngest",
      args: [{ dryRun: true, force: true, steps: ["fetch"] }],
    },
  ],
  [
    { method: "POST", path: "ingest", body: { force: true } },
    200,
    { fn: "triggerIngest", args: [{ force: true }] },
  ],
  [
    { method: "POST", path: "ingest", body: [] },
    400,
    { error: "body must be a JSON object" },
  ],
  [
    { method: "POST", path: "ingest", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [{ method: "GET", path: "status" }, 200, { fn: "getStatus", args: [] }],
  [
    { method: "GET", path: "diagnostics" },
    200,
    { fn: "getDiagnostics", args: [] },
  ],
  [
    { method: "GET", path: "users/summary" },
    200,
    { fn: "userStats", args: [] },
  ],
  [
    { method: "GET", path: "clients" },
    200,
    { fn: "fetchClientUsage", args: [] },
  ],
  [
    { method: "GET", path: "ios/store-stats", query: "?days=14" },
    200,
    { fn: "listStoreStats", args: [14] },
  ],
  [
    { method: "GET", path: "ios/store-stats" },
    200,
    { fn: "listStoreStats", args: [30] },
  ],
  [
    {
      method: "POST",
      path: "ios/store-stats",
      body: { days: [{ day: "2026-12-05", installs: 4 }] },
    },
    200,
    {
      upserted: {
        fn: "upsertStoreStats",
        args: [[{ day: "2026-12-05", metric: "installs", value: 4 }]],
      },
    },
  ],
  [
    {
      method: "POST",
      path: "ios/store-stats",
      body: { days: [{ day: "2026-12-05", installs: -4 }] },
    },
    400,
    { error: "installs must be a non-negative integer" },
  ],
  [
    {
      method: "POST",
      path: "ios/store-stats",
      body: { days: [{ day: "yesterday", installs: 4 }] },
    },
    400,
    { error: "day must be YYYY-MM-DD" },
  ],
  [
    {
      method: "POST",
      path: "ios/store-stats",
      body: { days: [{ day: "2026-12-05", revenue: 4 }] },
    },
    400,
    { error: "unknown metric: revenue" },
  ],
  [
    { method: "POST", path: "ios/store-stats", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "POST", path: "ios/store-stats", auth: false },
    401,
    { error: "unauthorized" },
  ],
  [
    { method: "POST", path: "clerk-sync" },
    200,
    { status: "ok", fn: "backfillClerkUsers" },
  ],
  [
    { method: "POST", path: "ga4-sync" },
    400,
    { fn: "syncGa4Insights", args: [{}] },
  ],
  [
    { method: "POST", path: "reprocess", body: { steps: ["score"] } },
    200,
    { fn: "reprocessToday", args: [{ steps: ["score"] }, "admin-token"] },
  ],
  [
    { method: "POST", path: "reprocess", body: null },
    200,
    { fn: "reprocessToday", args: [{}, "admin-token"] },
  ],
  [
    { method: "POST", path: "reprocess", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "GET", path: "preview/ranking", query: "?limit=3" },
    200,
    { fn: "previewRanking", args: ["3"] },
  ],
  [
    { method: "GET", path: "preview/ranking" },
    200,
    { fn: "previewRanking", args: [null] },
  ],
  [
    { method: "POST", path: "preview/tldr" },
    200,
    { fn: "previewTldr", args: [] },
  ],
  [
    { method: "POST", path: "unmerge", body: { pairs: [], dryRun: true } },
    200,
    { fn: "unmergeItems", args: [{ pairs: [], dryRun: true }, "admin-token"] },
  ],
  [
    { method: "POST", path: "unmerge" },
    200,
    { fn: "unmergeItems", args: [{}, "admin-token"] },
  ],
  [
    { method: "POST", path: "unmerge", body: "x" },
    400,
    { error: "body must be a JSON object" },
  ],
  [
    { method: "POST", path: "unmerge/check", body: { confirmLlm: true } },
    200,
    { fn: "checkDanglingUnmerge", args: [{ confirmLlm: true }] },
  ],
  [
    { method: "POST", path: "unmerge/undo", body: { batchId: 3 } },
    200,
    { fn: "undoUnmerge", args: [{ batchId: 3 }, "admin-token"] },
  ],
  [
    { method: "POST", path: "tags/backfill", body: { dryRun: false } },
    200,
    { fn: "backfillTags", args: [{ dryRun: false }, "admin-token"] },
  ],
  [
    { method: "POST", path: "tags/backfill" },
    200,
    { fn: "backfillTags", args: [{}, "admin-token"] },
  ],
  [
    {
      method: "POST",
      path: "papers/backfill",
      body: { from: "2026-12-01", to: "2026-12-10" },
    },
    200,
    {
      fn: "backfillPapers",
      args: [{ from: "2026-12-01", to: "2026-12-10" }, "admin-token"],
    },
  ],
  [
    {
      method: "POST",
      path: "papers/backfill-models",
      body: { after: "hf:a/b" },
    },
    200,
    {
      fn: "backfillPaperModelLinks",
      args: [{ after: "hf:a/b" }, "admin-token"],
    },
  ],
  [
    { method: "POST", path: "models/backfill", body: { releases: [] } },
    200,
    { fn: "backfillModelHistory", args: [{ releases: [] }, "admin-token"] },
  ],
  [
    { method: "POST", path: "models/reclassify", body: { after: "epoch:a/b" } },
    200,
    { fn: "reclassifyModels", args: [{ after: "epoch:a/b" }, "admin-token"] },
  ],
  [
    { method: "POST", path: "tldr/regenerate" },
    200,
    { fn: "regenerateTldr", args: [{}] },
  ],
  [
    {
      method: "POST",
      path: `tldr/regenerate/${DATE}`,
      body: { dryRun: true, date: "x" },
    },
    200,
    { fn: "regenerateTldr", args: [{ date: "2026-01-02", dryRun: true }] },
  ],
  [
    { method: "POST", path: `tldr/regenerate/${DATE}/x` },
    404,
    { error: "not found" },
  ],
  [
    { method: "GET", path: "jev-verdicts", query: "?limit=2&item=i9" },
    200,
    { fn: "listJevPanelVerdicts", args: [{ limit: "2", subjectId: "i9" }] },
  ],
  [
    { method: "GET", path: "jev-verdicts" },
    200,
    { fn: "listJevPanelVerdicts", args: [{ limit: null, subjectId: null }] },
  ],
  [
    {
      method: "POST",
      path: "jev-verdicts/v%201/override",
      body: { decision: "uphold", note: "n", actor: "x" },
    },
    200,
    {
      ok: true,
      fn: "overrideJevPanelVerdict",
      args: [
        { id: "v 1", decision: "uphold", note: "n", actor: "admin-token" },
      ],
    },
  ],
  [
    { method: "POST", path: "jev-verdicts/%E0%A4/override", body: {} },
    400,
    { error: "invalid verdict id" },
  ],
  [
    { method: "POST", path: "jev-verdicts/v/override", body: null },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "GET", path: "llm-calls", query: "?limit=9" },
    200,
    { fn: "getLlmCalls", args: ["9"] },
  ],
  [
    { method: "GET", path: "llm-calls" },
    200,
    { fn: "getLlmCalls", args: [null] },
  ],
  [
    { method: "GET", path: "items", query: "?limit=4" },
    200,
    { fn: "listItems", args: ["4"] },
  ],
  [{ method: "GET", path: "items" }, 200, { fn: "listItems", args: [null] }],
  [
    { method: "GET", path: "mail/preview", query: "?date=2026-01-02&lang=vi" },
    200,
    { fn: "renderDigestPreview", args: ["date=2026-01-02&lang=vi"] },
  ],
  [
    { method: "GET", path: "mail/feedback", query: "?days=3" },
    200,
    { feedback: { fn: "feedbackCounts", args: [3] } },
  ],
  [
    { method: "GET", path: "mail/feedback" },
    200,
    { feedback: { fn: "feedbackCounts", args: [0] } },
  ],
  [
    {
      method: "GET",
      path: "reports",
      query: "?days=3&target=summary&status=new",
    },
    200,
    {
      fn: "listReaderReports",
      args: [{ days: "3", target: "summary", status: "new" }],
    },
  ],
  [
    {
      method: "POST",
      path: "reports/decide",
      body: { ids: [1], status: "acted" },
    },
    200,
    { fn: "decideReaderReports", args: [{ ids: [1], status: "acted" }] },
  ],
  [
    { method: "GET", path: "agent/review", query: "?limit=5" },
    200,
    { fn: "listAgentReview", args: ["5"] },
  ],
  [
    {
      method: "POST",
      path: "agent/runs/start",
      body: { run_id: "gh-1", mode: "propose" },
    },
    200,
    { fn: "startAgentRun", args: [{ run_id: "gh-1", mode: "propose" }] },
  ],
  [
    { method: "POST", path: "agent/runs/finish", body: { run_id: "gh-1" } },
    200,
    { fn: "finishAgentRun", args: [{ run_id: "gh-1" }] },
  ],
  [
    { method: "POST", path: "agent/fixes", body: { kind: "summary_fix" } },
    200,
    { fn: "proposeFix", args: [{ kind: "summary_fix" }] },
  ],
  [
    { method: "POST", path: "agent/fixes", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    { method: "POST", path: "agent/fixes/7/apply" },
    200,
    { fn: "applyFix", args: [{ id: 7 }, "admin-token"] },
  ],
  [
    { method: "POST", path: "agent/fixes/7/undo" },
    200,
    { fn: "undoFix", args: [{ id: 7 }, "admin-token"] },
  ],
  [
    {
      method: "POST",
      path: "summaries/regenerate",
      body: { item_id: "a", lang: "en", length: "medium" },
    },
    200,
    {
      fn: "regenerateSummary",
      args: [{ item_id: "a", lang: "en", length: "medium" }],
    },
  ],
  [
    { method: "GET", path: "mail/inbox", query: "?status=pending" },
    200,
    { fn: "listInboundEmails", args: ["pending"] },
  ],
  [
    { method: "GET", path: "mail/subscribers" },
    200,
    { fn: "listSubscribers", args: [] },
  ],
  [
    { method: "GET", path: "mail/templates" },
    200,
    { fn: "listTemplates", args: [] },
  ],
  [
    { method: "GET", path: "mail/content" },
    200,
    { fn: "listMailContent", args: [] },
  ],
  [
    { method: "GET", path: "mail/campaigns" },
    200,
    { fn: "listCampaigns", args: [] },
  ],
  [
    { method: "GET", path: "mail/campaigns/c1" },
    200,
    { fn: "getCampaign", args: ["c1"] },
  ],
  [
    { method: "GET", path: "mail/campaigns/c1/preview" },
    200,
    { fn: "previewCampaign", args: [{ fn: "getCampaign", args: ["c1"] }] },
  ],
  [
    { method: "GET", path: "mail/campaigns/c1/preview/extra" },
    200,
    { fn: "previewCampaign", args: [{ fn: "getCampaign", args: ["c1"] }] },
  ],
  [{ method: "GET", path: "mail/campaigns/c1/x" }, 404, { error: "not found" }],
  [{ method: "GET", path: "mail" }, 404, { error: "not found" }],
  [
    { method: "PUT", path: "mail/templates/t1", body: { subject: "s" } },
    200,
    { fn: "upsertTemplate", args: ["t1", { subject: "s" }] },
  ],
  [
    { method: "PUT", path: "mail/templates/t1", body: null },
    200,
    { fn: "upsertTemplate", args: ["t1", {}] },
  ],
  [
    { method: "PUT", path: "mail/templates/t1", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    {
      method: "POST",
      path: "mail/preview",
      body: { subject: "s", body_md: "b", cta_url: "u" },
    },
    200,
    {
      fn: "previewCampaign",
      args: [
        {
          subject: "s",
          preheader: "",
          body_md: "b",
          cta_label: "",
          cta_url: "u",
        },
      ],
    },
  ],
  [
    { method: "POST", path: "mail/preview", body: { subject: "s" } },
    400,
    { error: "subject and body_md required" },
  ],
  [
    { method: "POST", path: "mail/campaigns", body: { subject: "s" } },
    200,
    { fn: "saveCampaign", args: [{ subject: "s" }] },
  ],
  [
    { method: "POST", path: "mail/wrap", body: { days: 7 } },
    200,
    { fn: "wrapCampaign", args: [{ days: 7 }] },
  ],
  [
    {
      method: "POST",
      path: "mail/campaigns/c1/wrap",
      body: { campaignId: "z", days: 7 },
    },
    200,
    { fn: "wrapCampaign", args: [{ campaignId: "c1", days: 7 }] },
  ],
  [
    { method: "POST", path: "mail/campaigns/c1/send" },
    200,
    { fn: "sendCampaign", args: ["c1", {}] },
  ],
  [
    { method: "POST", path: "mail/campaigns/c1/send", query: "?test=a%40b.co" },
    200,
    { fn: "sendCampaign", args: ["c1", { testEmail: "a@b.co" }] },
  ],
  [
    { method: "POST", path: "mail/campaigns/c1/send", query: "?test=" },
    400,
    { error: "test email required" },
  ],
  [
    { method: "DELETE", path: "mail/campaigns/c1" },
    404,
    { error: "not found" },
  ],
  [
    { method: "GET", path: "notifications" },
    200,
    { fn: "listNotifications", args: [] },
  ],
  [{ method: "GET", path: "audit" }, 200, { fn: "listAudit", args: [] }],
  [
    { method: "GET", path: "suggestions", query: "?limit=5" },
    200,
    { fn: "listPendingSuggestions", args: ["5"] },
  ],
  [
    { method: "GET", path: "suggestions" },
    200,
    { fn: "listPendingSuggestions", args: [null] },
  ],
  [
    { method: "GET", path: "knowledge", query: "?status=active" },
    200,
    { fn: "listTranslationKnowledge", args: ["active"] },
  ],
  [
    {
      method: "POST",
      path: "knowledge/decide",
      body: { id: "k", status: "active" },
    },
    200,
    { fn: "decideTranslationKnowledge", args: [{ id: "k", status: "active" }] },
  ],
  [
    { method: "POST", path: "knowledge/decide", body: null },
    200,
    { fn: "decideTranslationKnowledge", args: [{}] },
  ],
  [
    { method: "GET", path: "submissions", query: "?limit=2" },
    200,
    { fn: "listPendingSubmissions", args: ["2"] },
  ],
  [
    {
      method: "POST",
      path: "suggestions/decide",
      body: { id: "s", action: "approve" },
    },
    200,
    { fn: "decideSuggestion", args: [{ id: "s", action: "approve" }] },
  ],
  [
    {
      method: "POST",
      path: "submissions/decide",
      body: { id: "s", action: "reject" },
    },
    200,
    { fn: "decideSubmission", args: [{ id: "s", action: "reject" }] },
  ],
  [
    { method: "POST", path: "submissions/decide", rawBody: "{" },
    400,
    { error: "invalid JSON body" },
  ],
  [
    {
      method: "POST",
      path: "notify/digest/preview-email",
      body: { email: " a@b.co " },
    },
    200,
    { fn: "previewDigestEmail", args: ["a@b.co"] },
  ],
  [
    { method: "POST", path: "notify/digest/preview-email", rawBody: "{" },
    400,
    { error: "email required" },
  ],
  [
    {
      method: "POST",
      path: "notify/digest/preview",
      body: { chat_id: " -100 " },
    },
    200,
    { fn: "previewDigest", args: ["-100"] },
  ],
  [
    { method: "POST", path: "notify/digest/preview", body: { chat_id: "x y" } },
    400,
    { error: "chat_id required" },
  ],
  [
    { method: "POST", path: "notify/digest/preview", rawBody: "{" },
    400,
    { error: "chat_id required" },
  ],
  [
    { method: "POST", path: "notify/digest" },
    200,
    { fn: "retryTelegramDigest", args: [] },
  ],
  [
    {
      method: "POST",
      path: "notify/story-caption",
      body: { channel: "telegram", itemId: "i" },
    },
    200,
    { fn: "reviseStoryCaption", args: [{ channel: "telegram", itemId: "i" }] },
  ],
  [
    { method: "POST", path: "notify/story-caption", body: null },
    200,
    { fn: "reviseStoryCaption", args: [{}] },
  ],
  [
    { method: "GET", path: "notify/iv", query: "?id=i&lang=vi&image=1" },
    200,
    {
      fn: "ivFieldGateForOperator",
      args: [{ id: "i", lang: "vi", image: "1" }],
    },
  ],
  [
    { method: "GET", path: "notify/iv" },
    200,
    {
      fn: "ivFieldGateForOperator",
      args: [{ id: null, lang: null, image: null }],
    },
  ],
];

describe("admin REST routes", () => {
  it.each(ROWS)("%o answers %i", async (request, status, body) => {
    const res = await call(request);
    expect(res).toEqual({ status, cache: "no-store", body });
  });

  it("gates every route but GET /me before any handler runs", async () => {
    const gated = ROWS.filter(
      ([r]) => !(r.method === "GET" && r.path === "me")
    );
    for (const [request] of gated) {
      const res = await call({ ...request, auth: false });
      expect(res, `${request.method} ${request.path}`).toEqual({
        status: 401,
        cache: "no-store",
        body: { error: "unauthorized" },
      });
    }
    for (const mock of Object.values(handlers)) {
      if (vi.isMockFunction(mock)) expect(mock).not.toHaveBeenCalled();
    }
  });

  it("has GET /me as its only route that skips the gate", () => {
    expect(
      ADMIN_ROUTES.filter((route) => route.public).map(
        (route) => `${route.method} ${route.path}`
      )
    ).toEqual(["GET me"]);
  });

  it("has a row for every route in the table", () => {
    const reached = new Set(
      ROWS.map(
        ([r]) =>
          matchAdminRoute(r.method, r.path.split("/").filter(Boolean))?.route
      )
    );
    for (const route of ADMIN_ROUTES) {
      expect(reached.has(route), `${route.method} ${route.path}`).toBe(true);
    }
  });

  it("maps a handler error to its status, else 400", async () => {
    vi.mocked(handlers.deleteSource).mockResolvedValueOnce({
      error: "source not found",
      status: 404,
    });
    expect(await call({ method: "DELETE", path: "sources/s1" })).toEqual({
      status: 404,
      cache: "no-store",
      body: { error: "source not found" },
    });
    vi.mocked(handlers.pushItems).mockResolvedValueOnce({ error: "bad" });
    expect(await call({ method: "POST", path: "items", body: [] })).toEqual({
      status: 400,
      cache: "no-store",
      body: { error: "bad" },
    });
  });

  it("answers 500 with the message when the ingest trigger throws", async () => {
    vi.mocked(handlers.triggerIngest).mockRejectedValueOnce(
      new Error("create failed")
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await call({ method: "POST", path: "ingest" })).toEqual({
      status: 500,
      cache: "no-store",
      body: { error: "create failed" },
    });
  });

  it("reports a feedback read failure in a 200", async () => {
    const { feedbackCounts } = await import("../../worker/mail/feedback.js");
    vi.mocked(feedbackCounts).mockRejectedValueOnce(new Error("no table"));
    expect(await call({ method: "GET", path: "mail/feedback" })).toEqual({
      status: 200,
      cache: "no-store",
      body: { feedback: null, error: "Error: no table" },
    });
  });

  it("reports a reader-reports read failure in a 200", async () => {
    const { listReaderReports } = await import(
      "../../worker/reader-reports.js"
    );
    vi.mocked(listReaderReports).mockRejectedValueOnce(new Error("no table"));
    expect(await call({ method: "GET", path: "reports" })).toEqual({
      status: 200,
      cache: "no-store",
      body: { reports: null, error: "Error: no table" },
    });
  });

  it("answers a missing campaign with the mail error status, 404 by default", async () => {
    const { getCampaign } = await import("../../worker/mail/campaigns.js");
    vi.mocked(getCampaign).mockResolvedValueOnce({ error: "gone" } as never);
    expect(
      await call({ method: "GET", path: "mail/campaigns/c1/preview" })
    ).toEqual({ status: 404, cache: "no-store", body: { error: "gone" } });
  });

  it("answers a failed review resolve with the result status", async () => {
    const { resolveTranslationReview } = await import(
      "../../worker/translation-review-queue.js"
    );
    vi.mocked(resolveTranslationReview).mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: "stale",
    } as never);
    expect(
      await call({
        method: "POST",
        path: "translation-reviews/a/resolve",
        body: { action: "retry", note: "n" },
      })
    ).toEqual({
      status: 409,
      cache: "no-store",
      body: { ok: false, status: 409, error: "stale" },
    });
  });
});
