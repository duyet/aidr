import type { PushMessage } from "./push/jobs.js";
import type { StoryAgent } from "./story-agent/object.js";

export interface Env {
  ASSETS?: Fetcher;
  DB: D1Database;
  OG_CACHE?: R2Bucket;
  CF_VERSION_METADATA?: { id: string; tag: string; timestamp: string };
  IMAGES?: ImagesBinding;
  /** Per-IP cap on searches that need an embedding (worker/semantic/). */
  SEARCH_LIMITER?: RateLimit;
  /** Workers AI, used for embeddings only (worker/semantic/embed.ts). */
  AI?: Ai;
  /** Vectorize index `aidr-stories`. Unbound until the operator creates it. */
  STORY_VECTORS?: Vectorize;
  SEMANTIC_INDEX?: string;
  SEMANTIC_DEDUPE?: string;
  SEMANTIC_RELATED?: string;
  SEMANTIC_SEARCH?: string;
  SEMANTIC_DAILY_TEXTS?: string;
  SEMANTIC_DAILY_QUERIES?: string;
  SEMANTIC_DAILY_SEARCHES?: string;
  SEMANTIC_RETENTION_DAYS?: string;
  SEMANTIC_DUPLICATE_MIN?: string;
  SEMANTIC_DIFFERENT_MAX?: string;
  SEMANTIC_RELATED_MIN?: string;
  SEMANTIC_SEARCH_MIN?: string;
  NEWS_INGEST: Workflow;
  /** Singleton DO that arms a 30-minute alarm and coalesces ingest triggers.
   *  Optional so node tests can omit it; production wrangler always binds it. */
  NEWS_INGEST_SCHEDULER?: DurableObjectNamespace;
  INGEST_SCHEDULER_PAUSED?: string;
  /** "true" only on the deployed Worker: the `deploy` script sets it (worker/ingest/indexnow.ts). */
  INDEXNOW_ENABLED?: string;
  /** One Durable Object per signed-in reader (worker/story-agent/). */
  STORY_AGENT?: DurableObjectNamespace<StoryAgent>;
  /** "true" lets a reader ask about a story. Anything else is off. */
  AGENT_ENABLED?: string;
  AGENT_READER_DAILY?: string;
  AGENT_DAILY?: string;
  AGENT_WEB_DAILY?: string;
  ANYROUTER_AGENT_MODEL?: string;
  READ_LIMITER?: RateLimit;
  PAGE_LIMITER?: RateLimit;
  EVENTS_LIMITER?: RateLimit;
  PUSH_LIMITER?: RateLimit;
  VOTE_LIMITER?: RateLimit;
  /** Per-IP cap on `GET/PUT /api/me/prefs` (`[[ratelimits]]`). Optional so
   *  node tests can omit it. */
  PREFS_LIMITER?: RateLimit;
  /** APNs fan-out queue `aidr-push` (`worker/push/`). Optional so node tests
   *  can omit it. */
  PUSH_QUEUE?: Queue<PushMessage>;
  PUSH_ENABLED?: string;
  EXPLAIN_ENABLED?: string;
  SUMMARY_LENGTHS_ENABLED?: string;
  /** Comma-separated content fix kinds an apply-mode review run may write (worker/review-agent/fix-kinds.ts); empty applies none. */
  CLAUDE_AGENT_AUTO_APPLY?: string;
  /** "true" lets a finished news run start the content review. Unset stays off. */
  CLAUDE_AGENT_ENABLED?: string;
  /** propose or apply. Any other value starts the content review as propose. */
  CLAUDE_AGENT_MODE?: string;
  APNS_KEY_P8?: string;
  APNS_KEY_ID?: string;
  APNS_TEAM_ID?: string;
  APNS_TOPIC?: string;
  POSTHOG_PROJECT_TOKEN?: string;
  POSTHOG_HOST?: string;
  USAGE?: AnalyticsEngineDataset;
  ANYROUTER_BASE_URL: string;
  ANYROUTER_MODEL: string;
  ANYROUTER_TRANSLATE_MODEL?: string;
  ANYROUTER_TLDR_MODEL?: string;
  ANYROUTER_PAPER_DECK_MODEL?: string;
  ANYROUTER_ENGLISH_TRANSLATE_MODEL?: string;
  ANYROUTER_REVIEW_MODEL?: string;
  TRANSLATION_REVIEW_ENABLED?: string;
  FRESHNESS_CHECK?: string;
  FIRECRAWL_API_KEY?: string;
  /** Artificial Analysis key (header x-api-key). Unset or empty: the AA benchmark source is skipped. */
  AA_API_KEY?: string;
  ANYROUTER_QA_MODEL?: string;
  ANYROUTER_JEV_MODEL?: string;
  ANYROUTER_DECISION_MODEL?: string;
  JEV_PANEL_ENABLED?: string;
  JEV_PANEL_RELEVANCE_MODEL?: string;
  JEV_PANEL_SOURCE_QUALITY_MODEL?: string;
  JEV_PANEL_SAFETY_MODEL?: string;
  JEV_PANEL_TRANSLATION_FIDELITY_MODEL?: string;
  JEV_PANEL_QUORUM?: string;
  JEV_PANEL_DEBATE?: string;
  JEV_PANEL_FAIL_MODE?: string;
  JEV_PANEL_BUDGET_MS?: string;
  JEV_PANEL_APPLY_CATEGORY?: string;
  ANYROUTER_API_KEY: string;
  NEWS_ADMIN_TOKEN: string;
  CLERK_SECRET_KEY?: string;
  CLERK_PROXY_URL?: string;
  CLERK_PROXY_TIMEOUT_MS?: string;
  CLERK_WEBHOOK_SECRET?: string;
  CLERK_ISSUER?: string;
  NEWS_ADMIN_USER_IDS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_VI_CHAT_ID?: string;
  TELEGRAM_EN_CHAT_ID?: string;
  /** @deprecated Read only when TELEGRAM_VI_CHAT_ID is unset. */
  TELEGRAM_CHAT_ID?: string;
  NOTIFY_WEBHOOK_URL?: string;
  FACEBOOK_PAGE_ID?: string;
  FACEBOOK_PAGE_ACCESS_TOKEN?: string;
  YOUTUBE_CLIENT_ID?: string;
  YOUTUBE_CLIENT_SECRET?: string;
  YOUTUBE_REFRESH_TOKEN?: string;
  YOUTUBE_BROKER_SECRET?: string;
  YOUTUBE_WEB_CLIENT_ID?: string;
  YOUTUBE_WEB_CLIENT_SECRET?: string;
  YOUTUBE_TOKEN_MAX_AGE_DAYS?: string;
  YOUTUBE_CHANNEL_ID?: string;
  FACEBOOK_APP_ID?: string;
  FACEBOOK_GRAPH_VERSION?: string;
  SITE_URL?: string;
  /** Threads user id. Empty leaves the channel off. Not a wrangler var:
   *  nothing here is a committed id, and the notifier is not registered. */
  THREADS_USER_ID?: string;
  THREADS_ACCESS_TOKEN?: string;
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
  EMAIL_NOTES_FROM?: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_REPLY_TO?: string;
  MAIL_POSTAL_ADDRESS?: string;
  NEWS_UNSUBSCRIBE_SECRET?: string;
  OWNER_NOTIFY_EMAIL?: string;
  GA4_PROPERTY_ID?: string;
  GA4_SERVICE_ACCOUNT_JSON?: string;
  SENTRY_DSN?: string;
  TELEGRAM_OWNER_CHAT_ID?: string;
  GITHUB_ALERT_TOKEN?: string;
  /** Fine-grained PAT that starts the content review. Empty: the job does not start. */
  GITHUB_REVIEW_DISPATCH_TOKEN?: string;
  CF_ANALYTICS_API_TOKEN?: string;
  /** Basin SQL read token for the aidr-analytics warehouse. Empty: charts
   *  stay on the live Analytics Engine window only. */
  BASIN_SQL_TOKEN?: string;
  /** HTTP ingest URL of the Basin stream that appends settled days. */
  BASIN_INGEST_URL?: string;
  /** Bearer token for that URL when the stream has HTTP authentication on.
   *  Empty: the Worker binding sends the day, or the URL is posted only when
   *  the stream itself does not require a token. */
  BASIN_INGEST_TOKEN?: string;
  /** Basin stream binding. Present after deploy; no HTTP token required. */
  ANALYTICS_STREAM?: AnalyticsStreamBinding;
}

/** `send` resolves once Basin has accepted the records. */
export interface AnalyticsStreamBinding {
  send(records: readonly object[]): Promise<void>;
}
