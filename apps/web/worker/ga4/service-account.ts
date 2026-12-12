const GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token";

export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

const ASSERTION_TTL_SECONDS = 3600;
const CLOCK_SKEW_SECONDS = 60;

const GA4_TOKEN_TIMEOUT_MS = 10_000;

const CLIENT_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Ga4ServiceAccount {
  clientEmail: string;
  privateKey: string;
}

export function parseGa4ServiceAccount(
  raw: string | undefined | null
): Ga4ServiceAccount | null {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  if (record.type !== undefined && record.type !== "service_account") {
    return null;
  }

  const clientEmail =
    typeof record.client_email === "string" ? record.client_email.trim() : "";
  const privateKey =
    typeof record.private_key === "string" ? record.private_key.trim() : "";
  if (!CLIENT_EMAIL_RE.test(clientEmail)) return null;
  if (!privateKey.includes("PRIVATE KEY")) return null;

  return { clientEmail, privateKey };
}

function base64Url(input: string | ArrayBuffer): string {
  const bytes =
    typeof input === "string"
      ? new TextEncoder().encode(input)
      : new Uint8Array(input);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function pkcs8FromPem(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function buildGa4Assertion(
  account: Ga4ServiceAccount,
  nowSec: number
): Promise<string> {
  const issuedAt = nowSec - CLOCK_SKEW_SECONDS;
  const header = { alg: "RS256", typ: "JWT" };
  const claims = {
    iss: account.clientEmail,
    scope: GA4_SCOPE,
    aud: GOOGLE_TOKEN_URI,
    iat: issuedAt,
    exp: issuedAt + ASSERTION_TTL_SECONDS,
  };

  const signingInput = `${base64Url(JSON.stringify(header))}.${base64Url(
    JSON.stringify(claims)
  )}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pkcs8FromPem(account.privateKey) as unknown as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput) as unknown as BufferSource
  );
  return `${signingInput}.${base64Url(signature)}`;
}

export class Ga4AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Ga4AuthError";
  }
}

export async function fetchGa4AccessToken(
  account: Ga4ServiceAccount,
  opts: { now?: number; fetcher?: typeof fetch } = {}
): Promise<string> {
  const nowSec = opts.now ?? Math.floor(Date.now() / 1000);
  const fetcher = opts.fetcher ?? fetch;
  const assertion = await buildGa4Assertion(account, nowSec);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GA4_TOKEN_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetcher(GOOGLE_TOKEN_URI, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
      signal: controller.signal,
    });
  } catch (error) {
    throw new Ga4AuthError(
      error instanceof Error && error.name === "AbortError"
        ? "token request timed out"
        : "token request failed"
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Ga4AuthError(`token request rejected (${response.status})`);
  }

  const payload: unknown = await response.json().catch(() => null);
  const token =
    payload &&
    typeof payload === "object" &&
    !Array.isArray(payload) &&
    typeof (payload as { access_token?: unknown }).access_token === "string"
      ? ((payload as { access_token: string }).access_token ?? "").trim()
      : "";
  if (!token) throw new Ga4AuthError("token response carried no access token");
  return token;
}
