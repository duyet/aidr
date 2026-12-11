// The one App Store Connect client. Every script that talks to the API goes
// through here so a hung request fails in seconds instead of holding a CI job
// for its whole time limit.
import crypto from "node:crypto";

export const ASC = "https://api.appstoreconnect.apple.com";
export const TIMEOUT_MS = 30_000;
export const RETRIES = 2;

export function redact(text) {
  return String(text).replace(/\+[0-9][0-9\s()-]{6,}/g, "+[redacted]");
}

export function signAppStoreJwt(
  pem,
  { keyId, issuer, now = Math.floor(Date.now() / 1000) }
) {
  const header = Buffer.from(
    JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" })
  ).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: issuer,
      iat: now,
      exp: now + 19 * 60,
      aud: "appstoreconnect-v1",
    })
  ).toString("base64url");
  const data = `${header}.${payload}`;
  const signature = crypto.sign("sha256", Buffer.from(data), {
    key: crypto.createPrivateKey(pem),
    dsaEncoding: "ieee-p1363",
  });
  return `${data}.${signature.toString("base64url")}`;
}

const SAFE_TO_REPEAT = new Set(["GET", "HEAD", "PUT"]);

/**
 * fetch with a timeout. Only GET, HEAD and PUT are repeated, and only after a
 * network error, a timeout, a 429 or a 5xx: repeating a POST could create the
 * same record twice.
 */
export async function fetchWithTimeout(
  url,
  init = {},
  {
    timeoutMs = TIMEOUT_MS,
    retries = RETRIES,
    fetchImpl = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}
) {
  const method = (init.method || "GET").toUpperCase();
  const attempts = SAFE_TO_REPEAT.has(method) ? retries + 1 : 1;
  let failure;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const response = await fetchImpl(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (
        (response.status === 429 || response.status >= 500) &&
        attempt < attempts
      ) {
        failure = new Error(`${response.status}`);
      } else {
        return response;
      }
    } catch (error) {
      failure =
        error?.name === "TimeoutError"
          ? new Error(`timed out after ${timeoutMs / 1000}s`)
          : error;
      if (attempt === attempts) throw failure;
    }
    await sleep(500 * 2 ** (attempt - 1));
  }
  throw failure;
}

/**
 * Returns `(method, path, body?, { nullOn404 }?) => json`. `token` may be a
 * function so a long run can mint a fresh JWT per call. A failed call throws
 * an Error whose message is `METHOD path -> status detail`, whose `status`
 * is the HTTP status and whose `detail` is the API's own words.
 */
export function ascClient(token, options = {}) {
  return async function asc(method, path, body, { nullOn404 = false } = {}) {
    const bearer = typeof token === "function" ? token() : token;
    const response = await fetchWithTimeout(
      path.startsWith("http") ? path : ASC + path,
      {
        method,
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      },
      options
    );
    const text = await response.text();
    if (nullOn404 && response.status === 404) return null;
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!response.ok) {
      const detail =
        json?.errors
          ?.map((e) => e.detail || e.title)
          .filter(Boolean)
          .join("; ") || text.slice(0, 300);
      const error = new Error(
        redact(`${method} ${path} -> ${response.status} ${detail}`)
      );
      error.status = response.status;
      error.detail = redact(detail);
      throw error;
    }
    return json;
  };
}
