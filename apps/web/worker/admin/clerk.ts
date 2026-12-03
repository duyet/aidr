import type { Env } from "../types.js";

export interface ClerkPayload {
  sub: string;
  iss: string;
  exp: number;
  nbf?: number;
  role?: string;
  name?: string;
  first_name?: string;
  given_name?: string;
  last_name?: string;
  family_name?: string;
  username?: string;
}

const NAME_CLAIMS = [
  "name",
  "first_name",
  "given_name",
  "last_name",
  "family_name",
  "username",
] as const;

interface Jwk {
  kty: string;
  kid?: string;
  n?: string;
  e?: string;
  alg?: string;
  use?: string;
}

const CLOCK_SKEW_SECONDS = 10;
const JWKS_TTL_MS = 10 * 60 * 1000;
const JWKS_TIMEOUT_MS = 3000;
const JWKS_FAILURE_TTL_MS = 30 * 1000;

// Module-scope JWKS cache, keyed by issuer. Cloudflare Workers reuse the
// module scope across requests within the same isolate, so this amortizes
// the JWKS fetch without needing KV/Durable Objects.
const jwksCache = new Map<string, { keys: Jwk[]; fetchedAt: number }>();
// A failed lookup is remembered too: without it every forged token with a
// well-formed header refetches through our own /__clerk proxy.
const jwksFailedAt = new Map<string, number>();

function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad =
    padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function base64UrlDecodeJson(input: string): Record<string, unknown> | null {
  try {
    const bytes = base64UrlDecode(input);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

function claim(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

// A set `metadata.role` shadows `publicMetadata.role`, even when it is not
// "admin". The org role (`o.rol`) is not application admin.
function claimRole(raw: Record<string, unknown>): string | undefined {
  const metadataRole = claim(raw.metadata, "role");
  const role =
    metadataRole !== undefined
      ? metadataRole
      : claim(raw.publicMetadata, "role");
  return typeof role === "string" ? role : undefined;
}

function parseClerkClaims(raw: Record<string, unknown>): ClerkPayload | null {
  const iss = typeof raw.iss === "string" ? raw.iss : null;
  const sub = typeof raw.sub === "string" ? raw.sub : null;
  const exp = typeof raw.exp === "number" ? raw.exp : null;
  if (!iss || !sub || exp === null) return null;
  const payload: ClerkPayload = { sub, iss, exp };
  if (typeof raw.nbf === "number") payload.nbf = raw.nbf;
  const role = claimRole(raw);
  if (role !== undefined) payload.role = role;
  for (const key of NAME_CLAIMS) {
    const value = raw[key];
    if (typeof value === "string") payload[key] = value;
  }
  return payload;
}

async function fetchJwks(issuer: string): Promise<Jwk[]> {
  const cached = jwksCache.get(issuer);
  if (cached && Date.now() - cached.fetchedAt < JWKS_TTL_MS) {
    return cached.keys;
  }

  const failedAt = jwksFailedAt.get(issuer);
  if (failedAt !== undefined && Date.now() - failedAt < JWKS_FAILURE_TTL_MS) {
    return cached?.keys ?? [];
  }

  try {
    const res = await fetch(
      `${issuer.replace(/\/$/, "")}/.well-known/jwks.json`,
      { signal: AbortSignal.timeout(JWKS_TIMEOUT_MS) }
    );
    if (!res.ok) throw new Error(`jwks status ${res.status}`);
    const body = (await res.json()) as { keys?: Jwk[] };
    const keys = body.keys ?? [];
    jwksCache.set(issuer, { keys, fetchedAt: Date.now() });
    jwksFailedAt.delete(issuer);
    return keys;
  } catch (error) {
    jwksFailedAt.set(issuer, Date.now());
    console.warn(
      "clerk jwks lookup failed:",
      error instanceof Error ? error.message : "error"
    );
    return cached?.keys ?? [];
  }
}

export async function verifyClerkToken(
  token: string,
  env: Env
): Promise<ClerkPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;

  const header = base64UrlDecodeJson(headerPart);
  const raw = base64UrlDecodeJson(payloadPart);
  if (!header || !raw) return null;
  if (header.alg !== "RS256") return null;

  const payload = parseClerkClaims(raw);
  if (!payload) return null;

  // Fail closed: without a configured issuer, `iss` is attacker-controlled
  // and the JWKS below would be fetched from the attacker's host.
  if (!env.CLERK_ISSUER) return null;
  // Accept both the FAPI proxy URL and the legacy custom-domain issuer
  // (Cloudflare Error 1014 broke clerk.aidr.today CNAMEs; sessions may
  // still carry either iss until they refresh).
  const allowed = new Set([
    env.CLERK_ISSUER,
    "https://aidr.today/__clerk",
    "https://clerk.aidr.today",
  ]);
  if (!allowed.has(payload.iss)) return null;

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp + CLOCK_SKEW_SECONDS < now) return null;
  if (payload.nbf !== undefined && payload.nbf - CLOCK_SKEW_SECONDS > now) {
    return null;
  }

  const keys = await fetchJwks(payload.iss);
  const kid = typeof header.kid === "string" ? header.kid : undefined;
  const candidates = kid ? keys.filter((k) => k.kid === kid) : keys;

  const signature = base64UrlDecode(signaturePart);
  const signedData = new TextEncoder().encode(`${headerPart}.${payloadPart}`);

  for (const jwk of candidates) {
    if (jwk.kty !== "RSA") continue;
    try {
      const key = await crypto.subtle.importKey(
        "jwk",
        { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"]
      );
      const valid = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        signature as BufferSource,
        signedData as BufferSource
      );
      if (valid) return payload;
    } catch {
      // try next candidate key
    }
  }

  return null;
}

export function isClerkAdmin(payload: ClerkPayload, env: Env): boolean {
  const allowlist = (env.NEWS_ADMIN_USER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (allowlist.includes(payload.sub)) return true;

  return payload.role === "admin";
}
