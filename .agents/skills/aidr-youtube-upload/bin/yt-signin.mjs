#!/usr/bin/env node
// The sign-in uploads use. The Worker broker when both broker vars are set,
// otherwise a refresh-token grant against Google. One line on failure, and
// never a token, a client secret, or a response body.
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TIMEOUT_MS = 10_000;
const SAFE_ERROR =
  /^(invalid_grant|invalid_client|unauthorized_client|invalid_request|access_denied|not_configured|refresh_failed|unauthorized|network)$/;

/** "broker" when uploads would ask the Worker, "direct" for the refresh token, else "unconfigured". */
export function signInMode(env) {
  if (env.YOUTUBE_BROKER_URL && env.YOUTUBE_BROKER_SECRET) return "broker";
  if (
    env.YOUTUBE_CLIENT_ID &&
    env.YOUTUBE_CLIENT_SECRET &&
    env.YOUTUBE_REFRESH_TOKEN
  )
    return "direct";
  return "unconfigured";
}

/** A Google/broker error name, or null. Objects and free text stay out of the log. */
export function safeErrorCode(body) {
  const code = body && typeof body === "object" ? body.error : undefined;
  return typeof code === "string" && SAFE_ERROR.test(code) ? code : null;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ outcome: "ok" | "dead" | "unconfigured", mode: string, status: number, code: string | null, accessToken?: string }>}
 */
export async function probeYoutubeSignIn(env, fetchImpl = fetch) {
  const mode = signInMode(env);
  if (mode === "unconfigured")
    return { outcome: "unconfigured", mode, status: 0, code: null };
  const url = mode === "broker" ? env.YOUTUBE_BROKER_URL : GOOGLE_TOKEN_URL;
  const init =
    mode === "broker"
      ? {
          method: "POST",
          headers: { authorization: `Bearer ${env.YOUTUBE_BROKER_SECRET}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        }
      : {
          method: "POST",
          body: new URLSearchParams({
            client_id: env.YOUTUBE_CLIENT_ID,
            client_secret: env.YOUTUBE_CLIENT_SECRET,
            refresh_token: env.YOUTUBE_REFRESH_TOKEN,
            grant_type: "refresh_token",
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        };
  let res;
  try {
    res = await fetchImpl(url, init);
  } catch {
    return { outcome: "dead", mode, status: 0, code: "network" };
  }
  let body = null;
  try {
    body = JSON.parse(await res.text());
  } catch {
    body = null;
  }
  const code = safeErrorCode(body);
  const accessToken =
    body && typeof body.access_token === "string" ? body.access_token : "";
  if (!res.ok || !accessToken)
    return { outcome: "dead", mode, status: res.status, code };
  return { outcome: "ok", mode, status: res.status, code: null, accessToken };
}

/** The one line a person acts on. It names the status and a safe error code, nothing from the body. */
export function ownerLine(sign) {
  if (sign.outcome === "unconfigured")
    return "YouTube sign-in is not set up. Set YOUTUBE_BROKER_URL and YOUTUBE_BROKER_SECRET, or YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN. The channel owner signs in with node .agents/skills/aidr-youtube-upload/bin/yt-oauth.mjs.";
  if (sign.code === "network" || !sign.status)
    return "YouTube sign-in could not be reached, so nothing was rendered. Rerun once it answers.";
  const code = sign.code ? ` ${sign.code}` : "";
  return `YouTube sign-in is dead (HTTP ${sign.status}${code}). The channel owner has to sign in again: node .agents/skills/aidr-youtube-upload/bin/yt-oauth.mjs, then update the YOUTUBE_REFRESH_TOKEN secret. A token that dies every 7 days means the OAuth consent screen is still in Testing.`;
}

/** Detail after `FAIL: token`, safe to print. */
export function signInFailure(sign) {
  if (sign.outcome === "unconfigured")
    return "missing YOUTUBE_BROKER_URL and YOUTUBE_BROKER_SECRET, or YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET and YOUTUBE_REFRESH_TOKEN";
  if (sign.code === "network" || !sign.status) return "network";
  return sign.code
    ? `HTTP ${sign.status}: ${sign.code}`
    : `HTTP ${sign.status}`;
}

async function main() {
  const sign = await probeYoutubeSignIn(process.env);
  if (sign.outcome === "ok") {
    console.log(`YouTube sign-in ok (${sign.mode})`);
    return;
  }
  console.error(ownerLine(sign));
  process.exit(1);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await main();
