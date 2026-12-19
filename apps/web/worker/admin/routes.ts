import { contentChanged } from "../../src/lib/edge-policy.js";
import {
  ackOgCards,
  listOgCardCandidates,
  parseCardAcks,
  storeOgCard,
} from "../../src/lib/og-cards.js";
import { storeStoryThumb } from "../../src/lib/story-thumb.js";
import { backfillClerkUsers } from "../clerk-users.js";
import { fetchClientUsage } from "../client-usage.js";
import { syncGa4Insights } from "../ga4/insights.js";
import {
  listStoreStats,
  parseStoreStats,
  storeStatsDays,
  upsertStoreStats,
} from "../ios-store-stats.js";
import {
  listJevPanelVerdicts,
  overrideJevPanelVerdict,
} from "../jev-panel/audit.js";
import {
  getCampaign,
  isMailError,
  listCampaigns,
  listSubscribers,
  listTemplates,
  previewCampaign,
  saveCampaign,
  sendCampaign,
  upsertTemplate,
  wrapCampaign,
} from "../mail/campaigns.js";
import { listMailContent } from "../mail/content.js";
import { feedbackCounts } from "../mail/feedback.js";
import { renderDigestPreview } from "../mail/preview.js";
import type { AdminMcpToolName } from "../mcp/admin-tools.js";
import { previewDigest } from "../notify/index.js";
import { ivFieldGateForOperator } from "../notify/iv-gate.js";
import { decideReaderReports, listReaderReports } from "../reader-reports.js";
import {
  applyFix,
  finishAgentRun,
  listAgentReview,
  proposeFix,
  startAgentRun,
  undoFix,
} from "../review-agent/actions.js";
import { previewDigestEmail } from "../subscribe/send.js";
import { regenerateSummary } from "../summary-lengths/regenerate.js";
import {
  listTranslationReviewQueue,
  resolveTranslationReview,
} from "../translation-review-queue.js";
import type { Env } from "../types.js";
import { userStats } from "../user-stats.js";
import {
  checkAdminAuthRateLimit,
  classifyBearer,
  recordAdminAuthFailure,
} from "./auth.js";
import {
  retryTelegramDigest,
  reviseStoryCaption,
} from "./handlers/captions.js";
import { isHandlerError } from "./handlers/common.js";
import {
  deleteDayVideo,
  recordDayVideoPost,
  sendDayVideoTelegram,
  setDayVideo,
} from "./handlers/day-video.js";
import { listInboundEmails } from "./handlers/inbox.js";
import {
  backfillTags,
  previewRanking,
  reprocessToday,
  triggerIngest,
} from "./handlers/ingest.js";
import { listItems, pushItems, updateItem } from "./handlers/items.js";
import { backfillModelHistory, reclassifyModels } from "./handlers/models.js";
import {
  decideSubmission,
  decideSuggestion,
  decideTranslationKnowledge,
  listPendingSubmissions,
  listPendingSuggestions,
  listTranslationKnowledge,
} from "./handlers/moderation.js";
import { backfillPaperModelLinks, backfillPapers } from "./handlers/papers.js";
import { probePush } from "./handlers/push.js";
import { deleteSource, listSources, upsertSource } from "./handlers/sources.js";
import {
  getDiagnostics,
  getLlmCalls,
  getStatus,
  listAudit,
  listNotifications,
} from "./handlers/status.js";
import { previewTldr, regenerateTldr } from "./handlers/tldr.js";
import {
  checkDanglingUnmerge,
  undoUnmerge,
  unmergeItems,
} from "./handlers/unmerge.js";
import {
  fields,
  isRecord,
  readJsonBody,
  readOptionalJsonObject,
} from "./input.js";

type AdminMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface AdminRequest {
  env: Env;
  request: Request;
  url: URL;
  params: Record<string, string>;
  actor: string | null;
}

type ToolCall = (
  env: Env,
  args: Record<string, unknown>,
  actor: string
) => Promise<unknown>;

export interface AdminRoute {
  method: AdminMethod;
  path: string;
  public?: true;
  handle(req: AdminRequest): Promise<Response>;
  tool?: { name: AdminMcpToolName; call: ToolCall };
}

function badRequest(error: string): Response {
  return Response.json({ error }, { status: 400 });
}

function unauthorized(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

function handlerResponse(result: unknown, errorStatus = 400): Response {
  if (isHandlerError(result)) {
    return Response.json(
      { error: result.error },
      { status: result.status ?? errorStatus }
    );
  }
  return Response.json(result);
}

function mailResponse(result: unknown, errorStatus = 400): Response {
  if (isMailError(result)) {
    return Response.json(
      { error: result.error },
      { status: result.status ?? errorStatus }
    );
  }
  return Response.json(result);
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function pushRawItems(env: Env, items: unknown, actor: string | null) {
  return pushItems(env, items as Parameters<typeof pushItems>[1], actor);
}

async function regenerate({ env, request }: AdminRequest, date?: string) {
  const read = await readOptionalJsonObject(request);
  if ("error" in read) return badRequest(read.error);
  return handlerResponse(
    await regenerateTldr(env, { date, dryRun: read.body.dryRun })
  );
}

export const ADMIN_ROUTES: readonly AdminRoute[] = [
  {
    method: "GET",
    path: "me",
    public: true,
    async handle({ env, request }) {
      const rateLimited = await checkAdminAuthRateLimit(request, env);
      if (rateLimited) return rateLimited;
      const kind = await classifyBearer(request, env);
      if (kind === "invalid") await recordAdminAuthFailure(request, env);
      return Response.json({ admin: kind === "admin" });
    },
  },
  {
    method: "GET",
    path: "og-cards/candidates",
    async handle({ env, url }) {
      const limit = Number(url.searchParams.get("limit") ?? 200);
      const before = Number(url.searchParams.get("before")) || undefined;
      return Response.json({
        rows: await listOgCardCandidates(env.DB, {
          limit,
          before,
          now: Date.now(),
        }),
      });
    },
  },
  {
    method: "PUT",
    path: "thumbs/:id",
    handle: ({ env, request, params }) =>
      storeStoryThumb(env.DB, env.OG_CACHE, params.id, request),
  },
  {
    method: "PUT",
    path: "og-cards/:hash/:file",
    handle: ({ env, request, params }) =>
      storeOgCard(env.OG_CACHE, params.hash, params.file, request),
  },
  {
    method: "POST",
    path: "og-cards/ack",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      const acks = "error" in read ? null : parseCardAcks(read.body);
      if (!acks) return badRequest("invalid cards");
      return Response.json({
        acked: await ackOgCards(env.DB, acks, Date.now()),
      });
    },
  },
  {
    method: "GET",
    path: "translation-reviews",
    async handle({ env, url }) {
      return Response.json(
        await listTranslationReviewQueue(
          env,
          Number(url.searchParams.get("limit") ?? 50)
        )
      );
    },
  },
  {
    method: "POST",
    path: "translation-reviews/:attemptId/resolve",
    async handle({ env, request, params, actor }) {
      if (!actor) return unauthorized();
      const read = await readJsonBody(request);
      if ("error" in read || !isRecord(read.body)) {
        return badRequest("invalid JSON body");
      }
      const attemptId = decodeSegment(params.attemptId);
      if (attemptId === null) return badRequest("invalid attempt id");
      const { action, note } = read.body;
      if (
        !attemptId ||
        (action !== "accept_original" && action !== "retry") ||
        typeof note !== "string"
      ) {
        return badRequest("attempt id, action, and note are required");
      }
      const result = await resolveTranslationReview(env, {
        attemptId,
        action,
        actor,
        note,
      });
      return Response.json(result, { status: result.ok ? 200 : result.status });
    },
  },
  {
    method: "POST",
    path: "items",
    async handle({ env, request, actor }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      if (isRecord(read.body) && "action" in read.body) {
        return handlerResponse(await updateItem(env, read.body, actor));
      }
      return handlerResponse(await pushRawItems(env, read.body, actor));
    },
    tool: {
      name: "push_items",
      call: (env, args, actor) => pushRawItems(env, args.items, actor),
    },
  },
  {
    method: "GET",
    path: "sources",
    handle: async ({ env }) => Response.json(await listSources(env)),
    tool: { name: "list_sources", call: (env) => listSources(env) },
  },
  {
    method: "PUT",
    path: "sources/:id",
    async handle({ env, request, params, actor }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await upsertSource(env, params.id, read.body, actor)
      );
    },
    tool: {
      name: "upsert_source",
      call: (env, args, actor) => upsertSource(env, args.id, args, actor),
    },
  },
  {
    method: "DELETE",
    path: "sources/:id",
    handle: async ({ env, params, actor }) =>
      handlerResponse(await deleteSource(env, params.id, actor)),
    tool: {
      name: "delete_source",
      call: (env, args, actor) => deleteSource(env, args.id, actor),
    },
  },
  {
    method: "PUT",
    path: "day-videos/:date",
    async handle({ env, request, params, actor }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await setDayVideo(env, params.date, read.body, actor)
      );
    },
    tool: {
      name: "set_day_video",
      call: (env, args, actor) =>
        setDayVideo(
          env,
          args.date,
          {
            lang: args.lang,
            video: args.video,
            short: args.short,
            title: args.title,
          },
          actor
        ),
    },
  },
  {
    method: "DELETE",
    path: "day-videos/:date",
    handle: async ({ env, url, params }) =>
      handlerResponse(
        await deleteDayVideo(
          env,
          params.date,
          url.searchParams.get("lang") ?? undefined
        )
      ),
    tool: {
      name: "delete_day_video",
      call: (env, args) => deleteDayVideo(env, args.date, args.lang),
    },
  },
  {
    method: "POST",
    path: "day-videos/:date/telegram",
    async handle({ env, request, params }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await sendDayVideoTelegram(env, params.date, read.body)
      );
    },
    tool: {
      name: "send_day_video_telegram",
      call: (env, args) =>
        sendDayVideoTelegram(env, args.date, {
          lang: args.lang,
          chat_id: args.chat_id,
        }),
    },
  },
  {
    method: "PUT",
    path: "day-videos/:date/posts",
    async handle({ env, request, params }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await recordDayVideoPost(env, params.date, read.body)
      );
    },
  },
  {
    method: "POST",
    path: "content/changed",
    async handle({ env, request }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return Response.json(
        await contentChanged(env, { bump: read.body.bump !== false })
      );
    },
  },
  {
    method: "POST",
    path: "ingest",
    async handle({ env, request, url }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      const queryForce = url.searchParams.get("force") === "1";
      try {
        return handlerResponse(
          await triggerIngest(env, {
            ...read.body,
            force: queryForce ? true : read.body.force,
          })
        );
      } catch (error) {
        console.error("ingest trigger failed:", error);
        return Response.json(
          { error: error instanceof Error ? error.message : String(error) },
          { status: 500 }
        );
      }
    },
    tool: {
      name: "trigger_ingest",
      call: (env, args) =>
        triggerIngest(env, {
          force: args.force,
          dryRun: args.dryRun,
          steps: args.steps,
        }),
    },
  },
  {
    method: "GET",
    path: "status",
    handle: async ({ env }) => Response.json(await getStatus(env)),
    tool: { name: "get_status", call: (env) => getStatus(env) },
  },
  {
    method: "GET",
    path: "diagnostics",
    handle: async ({ env }) => Response.json(await getDiagnostics(env)),
    tool: { name: "get_diagnostics", call: (env) => getDiagnostics(env) },
  },
  {
    method: "GET",
    path: "clients",
    handle: async ({ env }) => Response.json(await fetchClientUsage(env)),
  },
  {
    method: "POST",
    path: "ios/store-stats",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      const parsed = parseStoreStats(read.body);
      if ("error" in parsed) return badRequest(parsed.error);
      return Response.json({
        upserted: await upsertStoreStats(env.DB, parsed.rows),
      });
    },
  },
  {
    method: "GET",
    path: "ios/store-stats",
    handle: async ({ env, url }) =>
      Response.json(
        await listStoreStats(
          env.DB,
          storeStatsDays(url.searchParams.get("days"))
        )
      ),
  },
  {
    method: "POST",
    path: "clerk-sync",
    async handle({ env }) {
      const result = await backfillClerkUsers(env);
      return Response.json(result, {
        status: result.status === "ok" ? 200 : 400,
      });
    },
  },
  {
    method: "POST",
    path: "ga4-sync",
    async handle({ env }) {
      const result = await syncGa4Insights(env, {});
      return Response.json(result, {
        status: result.status === "ok" ? 200 : 400,
      });
    },
  },
  {
    method: "POST",
    path: "reprocess",
    async handle({ env, request, actor }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await reprocessToday(
          env,
          (read.body ?? {}) as Parameters<typeof reprocessToday>[1],
          actor
        )
      );
    },
  },
  {
    method: "GET",
    path: "preview/ranking",
    handle: async ({ env, url }) =>
      Response.json(await previewRanking(env, url.searchParams.get("limit"))),
    tool: {
      name: "preview_ranking",
      call: (env, args) => previewRanking(env, args.limit),
    },
  },
  {
    method: "POST",
    path: "preview/tldr",
    handle: async ({ env }) => Response.json(await previewTldr(env)),
    tool: { name: "preview_tldr", call: (env) => previewTldr(env) },
  },
  {
    method: "POST",
    path: "unmerge",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await unmergeItems(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "unmerge/check",
    async handle({ env, request }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await checkDanglingUnmerge(env, read.body));
    },
  },
  {
    method: "POST",
    path: "unmerge/undo",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await undoUnmerge(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "tags/backfill",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await backfillTags(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "papers/backfill",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await backfillPapers(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "papers/backfill-models",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await backfillPaperModelLinks(env, read.body, actor)
      );
    },
  },
  {
    method: "POST",
    path: "models/backfill",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await backfillModelHistory(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "models/reclassify",
    async handle({ env, request, actor }) {
      const read = await readOptionalJsonObject(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await reclassifyModels(env, read.body, actor));
    },
  },
  {
    method: "POST",
    path: "tldr/regenerate",
    handle: (req) => regenerate(req),
  },
  {
    method: "POST",
    path: "tldr/regenerate/:date",
    handle: (req) => regenerate(req, req.params.date),
  },
  {
    method: "GET",
    path: "jev-verdicts",
    handle: async ({ env, url }) =>
      Response.json(
        await listJevPanelVerdicts(env, {
          limit: url.searchParams.get("limit"),
          subjectId: url.searchParams.get("item"),
        })
      ),
  },
  {
    method: "POST",
    path: "jev-verdicts/:verdictId/override",
    async handle({ env, request, params, actor }) {
      if (!actor) return unauthorized();
      const read = await readJsonBody(request);
      if ("error" in read || !isRecord(read.body)) {
        return badRequest("invalid JSON body");
      }
      const id = decodeSegment(params.verdictId);
      if (id === null) return badRequest("invalid verdict id");
      const result = await overrideJevPanelVerdict(env, {
        id,
        decision: read.body.decision,
        note: read.body.note,
        actor,
      });
      return Response.json(result, { status: result.ok ? 200 : result.status });
    },
  },
  {
    method: "GET",
    path: "llm-calls",
    handle: async ({ env, url }) =>
      Response.json(await getLlmCalls(env, url.searchParams.get("limit"))),
  },
  {
    method: "GET",
    path: "items",
    handle: async ({ env, url }) =>
      Response.json(await listItems(env, url.searchParams.get("limit"))),
  },
  {
    method: "GET",
    path: "mail/preview",
    handle: ({ env, url }) => renderDigestPreview(env, url.searchParams),
  },
  {
    method: "GET",
    path: "mail/feedback",
    async handle({ env, url }) {
      const days = Number(url.searchParams.get("days"));
      try {
        return Response.json({ feedback: await feedbackCounts(env, days) });
      } catch (error) {
        return Response.json({ feedback: null, error: String(error) });
      }
    },
  },
  {
    method: "GET",
    path: "reports",
    async handle({ env, url }) {
      try {
        return Response.json(
          await listReaderReports(env, {
            days: url.searchParams.get("days"),
            target: url.searchParams.get("target"),
            status: url.searchParams.get("status"),
          })
        );
      } catch (error) {
        return Response.json({ reports: null, error: String(error) });
      }
    },
    tool: {
      name: "list_reader_reports",
      call: (env, args) =>
        listReaderReports(env, {
          days: args.days,
          target: args.target,
          status: args.status,
        }),
    },
  },
  {
    method: "POST",
    path: "summaries/regenerate",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await regenerateSummary(env, read.body));
    },
  },
  {
    method: "POST",
    path: "reports/decide",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await decideReaderReports(env, read.body));
    },
    tool: {
      name: "decide_reader_reports",
      call: (env, args) => decideReaderReports(env, args),
    },
  },
  {
    method: "GET",
    path: "agent/review",
    handle: async ({ env, url }) =>
      Response.json(await listAgentReview(env, url.searchParams.get("limit"))),
  },
  {
    method: "POST",
    path: "agent/runs/start",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await startAgentRun(env, fields(read.body)));
    },
    tool: {
      name: "start_agent_run",
      call: (env, args) => startAgentRun(env, args),
    },
  },
  {
    method: "POST",
    path: "agent/runs/finish",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await finishAgentRun(env, fields(read.body)));
    },
    tool: {
      name: "finish_agent_run",
      call: (env, args) => finishAgentRun(env, args),
    },
  },
  {
    method: "POST",
    path: "agent/fixes",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await proposeFix(env, fields(read.body)));
    },
    tool: { name: "propose_fix", call: (env, args) => proposeFix(env, args) },
  },
  {
    method: "POST",
    path: "agent/fixes/:id/apply",
    handle: async ({ env, params, actor }) =>
      handlerResponse(
        await applyFix(env, { id: Number(params.id) }, actor ?? "admin")
      ),
    tool: {
      name: "apply_fix",
      call: (env, args, actor) => applyFix(env, args, actor),
    },
  },
  {
    method: "POST",
    path: "agent/fixes/:id/undo",
    handle: async ({ env, params, actor }) =>
      handlerResponse(
        await undoFix(env, { id: Number(params.id) }, actor ?? "admin")
      ),
    tool: {
      name: "undo_fix",
      call: (env, args, actor) => undoFix(env, args, actor),
    },
  },
  {
    method: "GET",
    path: "mail/inbox",
    async handle({ env, url }) {
      return handlerResponse(
        await listInboundEmails(env, url.searchParams.get("status"))
      );
    },
  },
  {
    method: "GET",
    path: "mail/subscribers",
    handle: async ({ env }) => Response.json(await listSubscribers(env)),
  },
  {
    method: "GET",
    path: "mail/templates",
    handle: async ({ env }) => Response.json(await listTemplates(env)),
  },
  {
    method: "PUT",
    path: "mail/templates/:id",
    async handle({ env, request, params }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return mailResponse(
        await upsertTemplate(
          env,
          params.id,
          (read.body ?? {}) as Record<string, unknown>
        )
      );
    },
  },
  {
    method: "GET",
    path: "mail/content",
    handle: async ({ env }) => Response.json(await listMailContent(env)),
  },
  {
    method: "POST",
    path: "mail/preview",
    async handle({ request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      const draft = (read.body ?? {}) as {
        subject?: string;
        preheader?: string;
        body_md?: string;
        cta_label?: string;
        cta_url?: string;
      };
      if (!draft.subject || !draft.body_md) {
        return badRequest("subject and body_md required");
      }
      return Response.json(
        previewCampaign({
          subject: draft.subject,
          preheader: draft.preheader ?? "",
          body_md: draft.body_md,
          cta_label: draft.cta_label ?? "",
          cta_url: draft.cta_url ?? "",
        })
      );
    },
  },
  {
    method: "GET",
    path: "mail/campaigns",
    handle: async ({ env }) => Response.json(await listCampaigns(env)),
  },
  {
    method: "GET",
    path: "mail/campaigns/:id",
    handle: async ({ env, params }) =>
      mailResponse(await getCampaign(env, params.id), 404),
  },
  {
    method: "GET",
    path: "mail/campaigns/:id/preview/*",
    async handle({ env, params }) {
      const campaign = await getCampaign(env, params.id);
      if (isMailError(campaign)) return mailResponse(campaign, 404);
      return Response.json(previewCampaign(campaign));
    },
  },
  {
    method: "POST",
    path: "mail/campaigns",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return mailResponse(
        await saveCampaign(
          env,
          (read.body ?? {}) as Parameters<typeof saveCampaign>[1]
        )
      );
    },
  },
  {
    method: "POST",
    path: "mail/wrap",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return mailResponse(
        await wrapCampaign(
          env,
          (read.body ?? {}) as Parameters<typeof wrapCampaign>[1]
        )
      );
    },
  },
  {
    method: "POST",
    path: "mail/campaigns/:id/wrap",
    async handle({ env, request, params }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return mailResponse(
        await wrapCampaign(env, {
          ...((read.body ?? {}) as object),
          campaignId: params.id,
        })
      );
    },
  },
  {
    method: "POST",
    path: "mail/campaigns/:id/send",
    async handle({ env, url, params }) {
      const hasTest = url.searchParams.has("test");
      const testEmail = url.searchParams.get("test")?.trim() || undefined;
      if (hasTest && !testEmail) return badRequest("test email required");
      const lang = url.searchParams.get("lang");
      if (lang !== null && lang !== "en" && lang !== "vi")
        return badRequest("lang must be en or vi");
      return mailResponse(
        await sendCampaign(
          env,
          params.id,
          hasTest ? { testEmail } : lang ? { lang } : {}
        )
      );
    },
  },
  {
    method: "GET",
    path: "users/summary",
    handle: async ({ env }) => Response.json(await userStats(env.DB)),
  },
  {
    method: "GET",
    path: "notifications",
    handle: async ({ env }) => Response.json(await listNotifications(env)),
  },
  {
    method: "GET",
    path: "audit",
    handle: async ({ env }) => Response.json(await listAudit(env)),
  },
  {
    method: "GET",
    path: "suggestions",
    handle: async ({ env, url }) =>
      Response.json(
        await listPendingSuggestions(env, url.searchParams.get("limit"))
      ),
  },
  {
    method: "GET",
    path: "knowledge",
    handle: async ({ env, url }) =>
      Response.json(
        await listTranslationKnowledge(env, url.searchParams.get("status"))
      ),
  },
  {
    method: "POST",
    path: "knowledge/decide",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await decideTranslationKnowledge(
          env,
          (read.body ?? {}) as Parameters<typeof decideTranslationKnowledge>[1]
        )
      );
    },
  },
  {
    method: "GET",
    path: "submissions",
    handle: async ({ env, url }) =>
      Response.json(
        await listPendingSubmissions(env, url.searchParams.get("limit"))
      ),
  },
  {
    method: "POST",
    path: "suggestions/decide",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await decideSuggestion(
          env,
          (read.body ?? {}) as Parameters<typeof decideSuggestion>[1]
        )
      );
    },
  },
  {
    method: "POST",
    path: "submissions/decide",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(
        await decideSubmission(
          env,
          (read.body ?? {}) as Parameters<typeof decideSubmission>[1]
        )
      );
    },
  },
  {
    method: "POST",
    path: "notify/digest/preview-email",
    async handle({ env, request }) {
      const { email } = fields(await request.json().catch(() => null));
      const address = typeof email === "string" ? email.trim() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
        return badRequest("email required");
      }
      return Response.json(await previewDigestEmail(env, address));
    },
  },
  {
    method: "POST",
    path: "notify/digest/preview",
    async handle({ env, request }) {
      const { chat_id } = fields(await request.json().catch(() => null));
      const chatId = typeof chat_id === "string" ? chat_id.trim() : "";
      if (!/^-?\d+$|^@\w+$/.test(chatId)) {
        return badRequest("chat_id required");
      }
      return Response.json(await previewDigest(env, chatId));
    },
  },
  {
    method: "POST",
    path: "notify/digest",
    handle: async ({ env }) => Response.json(await retryTelegramDigest(env)),
  },
  {
    method: "POST",
    path: "notify/story-caption",
    async handle({ env, request }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await reviseStoryCaption(env, fields(read.body)));
    },
  },
  {
    method: "POST",
    path: "push/probe",
    async handle({ env, request, actor }) {
      const read = await readJsonBody(request);
      if ("error" in read) return badRequest(read.error);
      return handlerResponse(await probePush(env, read.body, actor));
    },
  },
  {
    method: "GET",
    path: "notify/iv",
    handle: async ({ env, url }) =>
      Response.json(
        await ivFieldGateForOperator(env, {
          id: url.searchParams.get("id"),
          lang: url.searchParams.get("lang"),
          image: url.searchParams.get("image"),
        })
      ),
  },
];

function matchPath(
  path: string,
  segments: readonly string[]
): Record<string, string> | null {
  const parts = path.split("/");
  const params: Record<string, string> = {};
  for (const [index, part] of parts.entries()) {
    if (part === "*") return params;
    const segment = segments[index];
    if (segment === undefined) return null;
    if (part.startsWith(":")) params[part.slice(1)] = segment;
    else if (part !== segment) return null;
  }
  return parts.length === segments.length ? params : null;
}

export function matchAdminRoute(
  method: string,
  segments: readonly string[]
): { route: AdminRoute; params: Record<string, string> } | null {
  for (const route of ADMIN_ROUTES) {
    if (route.method !== method) continue;
    const params = matchPath(route.path, segments);
    if (params) return { route, params };
  }
  return null;
}

export function adminToolCall(name: AdminMcpToolName): ToolCall {
  const route = ADMIN_ROUTES.find((entry) => entry.tool?.name === name);
  if (!route?.tool) throw new Error(`no admin route runs tool ${name}`);
  return route.tool.call;
}
