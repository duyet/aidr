import { describe, expect, it, vi } from "vitest";
import { type ClerkPayload, isClerkAdmin } from "../admin/clerk.js";
import type { Env } from "../types.js";

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    NEWS_INGEST: {} as Workflow,
    ANYROUTER_BASE_URL: "https://anyrouter.dev/api/v1",
    ANYROUTER_MODEL: "test-model",
    ANYROUTER_API_KEY: "test-key",
    NEWS_ADMIN_TOKEN: "secret-token",
    ...overrides,
  };
}

function makePayload(overrides: Partial<ClerkPayload> = {}): ClerkPayload {
  return {
    sub: "user_123",
    iss: "https://clerk.aidr.today",
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  };
}

describe("isClerkAdmin", () => {
  it("is false with no allowlist and no role claim", () => {
    const env = makeEnv();
    expect(isClerkAdmin(makePayload(), env)).toBe(false);
  });

  it("is true when sub is in the comma-separated NEWS_ADMIN_USER_IDS allowlist", () => {
    const env = makeEnv({
      NEWS_ADMIN_USER_IDS: "user_abc, user_123 ,user_xyz",
    });
    expect(isClerkAdmin(makePayload({ sub: "user_123" }), env)).toBe(true);
  });

  it("is false when sub is not in the allowlist", () => {
    const env = makeEnv({ NEWS_ADMIN_USER_IDS: "user_abc,user_xyz" });
    expect(isClerkAdmin(makePayload({ sub: "user_123" }), env)).toBe(false);
  });

  it("is true for metadata.role === 'admin'", () => {
    const env = makeEnv();
    const payload = makePayload({ metadata: { role: "admin" } });
    expect(isClerkAdmin(payload, env)).toBe(true);
  });

  it("is true for publicMetadata.role === 'admin'", () => {
    const env = makeEnv();
    const payload = makePayload({ publicMetadata: { role: "admin" } });
    expect(isClerkAdmin(payload, env)).toBe(true);
  });

  it("is false for the shortened o.rol === 'admin' claim (org role is not site admin)", () => {
    const env = makeEnv();
    const payload = makePayload({ o: { rol: "admin" } });
    expect(isClerkAdmin(payload, env)).toBe(false);
  });

  it("is false when a role claim is present but not 'admin'", () => {
    const env = makeEnv();
    const payload = makePayload({ metadata: { role: "member" } });
    expect(isClerkAdmin(payload, env)).toBe(false);
  });
});

vi.mock("../admin/clerk.js", async () => {
  const actual =
    await vi.importActual<typeof import("../admin/clerk.js")>(
      "../admin/clerk.js"
    );
  return {
    ...actual,
    verifyClerkToken: vi.fn(),
  };
});

describe("checkAdminAuth (Clerk path mocked, no real JWKS fetch)", () => {
  it("checkAuth-style bearer still passes checkAdminAuth", async () => {
    const { checkAdminAuth } = await import("../admin/auth.js");
    const env = makeEnv();
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer secret-token" },
    });
    expect(await checkAdminAuth(req, env)).toBeNull();
  });

  it("rejects when bearer is neither the static token nor a valid Clerk JWT", async () => {
    const clerk = await import("../admin/clerk.js");
    vi.mocked(clerk.verifyClerkToken).mockResolvedValueOnce(null);
    const { checkAdminAuth } = await import("../admin/auth.js");
    const env = makeEnv();
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer garbage" },
    });
    const res = await checkAdminAuth(req, env);
    expect(res?.status).toBe(401);
  });

  it("passes when the Clerk JWT verifies and resolves to an admin", async () => {
    const clerk = await import("../admin/clerk.js");
    vi.mocked(clerk.verifyClerkToken).mockResolvedValueOnce(
      makePayload({ sub: "user_123" })
    );
    const { checkAdminAuth } = await import("../admin/auth.js");
    const env = makeEnv({ NEWS_ADMIN_USER_IDS: "user_123" });
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer some.clerk.jwt" },
    });
    expect(await checkAdminAuth(req, env)).toBeNull();
  });

  it("rejects when the Clerk JWT verifies but the user is not an admin", async () => {
    const clerk = await import("../admin/clerk.js");
    vi.mocked(clerk.verifyClerkToken).mockResolvedValueOnce(
      makePayload({ sub: "user_not_admin" })
    );
    const { checkAdminAuth } = await import("../admin/auth.js");
    const env = makeEnv({ NEWS_ADMIN_USER_IDS: "user_123" });
    const req = new Request("https://x/", {
      headers: { Authorization: "Bearer some.clerk.jwt" },
    });
    const res = await checkAdminAuth(req, env);
    expect(res?.status).toBe(401);
  });
});

describe("verifyClerkToken JWKS failure", () => {
  const exp = () => Math.floor(Date.now() / 1000) + 3600;
  const enc = (o: unknown) =>
    btoa(JSON.stringify(o))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  const token = (iss: string) =>
    `${enc({ alg: "RS256", kid: "k1" })}.${enc({ iss, sub: "u", exp: exp() })}.c2ln`;

  async function actual() {
    return (
      await vi.importActual<typeof import("../admin/clerk.js")>(
        "../admin/clerk.js"
      )
    ).verifyClerkToken;
  }

  it("answers null, not a throw, when the JWKS fetch fails, and does not refetch for 30 s", async () => {
    const verify = await actual();
    const issuer = "https://jwks-down.example/__clerk";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("network down"));
    const env = makeEnv({ CLERK_ISSUER: issuer });
    await expect(verify(token(issuer), env)).resolves.toBeNull();
    await expect(verify(token(issuer), env)).resolves.toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31_000);
    await expect(verify(token(issuer), env)).resolves.toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
    fetchSpy.mockRestore();
  });

  it("caches a non-OK reply the same way", async () => {
    const verify = await actual();
    const issuer = "https://jwks-502.example/__clerk";
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () => new Response("bad gateway", { status: 502 })
      );
    const env = makeEnv({ CLERK_ISSUER: issuer });
    await expect(verify(token(issuer), env)).resolves.toBeNull();
    await expect(verify(token(issuer), env)).resolves.toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockRestore();
  });
});

describe("verifyClerkToken issuer gate", () => {
  function fakeJwt(payload: Record<string, unknown>): string {
    const enc = (o: unknown) =>
      btoa(JSON.stringify(o))
        .replace(/=+$/, "")
        .replace(/\+/g, "-")
        .replace(/\//g, "_");
    return `${enc({ alg: "RS256", kid: "k1" })}.${enc(payload)}.c2ln`;
  }

  it("rejects without fetching JWKS when CLERK_ISSUER is unset, so a forged iss cannot point key lookup at an attacker host", async () => {
    const { verifyClerkToken } =
      await vi.importActual<typeof import("../admin/clerk.js")>(
        "../admin/clerk.js"
      );
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const token = fakeJwt({
      iss: "https://attacker.example",
      sub: "user_1",
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    await expect(
      verifyClerkToken(token, makeEnv({ CLERK_ISSUER: undefined }))
    ).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("a signed token's claims", () => {
  const issuer = "https://signed.example/__clerk";
  const env = makeEnv({ CLERK_ISSUER: issuer });
  const b64url = (bytes: Uint8Array) =>
    btoa(String.fromCharCode(...bytes))
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  const enc = (o: unknown) =>
    b64url(new TextEncoder().encode(JSON.stringify(o)));
  const keys = crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );

  async function sign(claims: Record<string, unknown>): Promise<string> {
    const { privateKey } = await keys;
    const body = `${enc({ alg: "RS256", kid: "k1" })}.${enc({
      iss: issuer,
      sub: "user_9",
      exp: Math.floor(Date.now() / 1000) + 3600,
      ...claims,
    })}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      privateKey,
      new TextEncoder().encode(body)
    );
    return `${body}.${b64url(new Uint8Array(signature))}`;
  }

  async function verifyAndDecide(claims: Record<string, unknown>) {
    const { publicKey } = await keys;
    const jwk = await crypto.subtle.exportKey("jwk", publicKey);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () =>
        Response.json({ keys: [{ ...jwk, kid: "k1" }] })
      );
    const { verifyClerkToken } =
      await vi.importActual<typeof import("../admin/clerk.js")>(
        "../admin/clerk.js"
      );
    const payload = await verifyClerkToken(await sign(claims), env);
    fetchSpy.mockRestore();
    return { payload, admin: payload ? isClerkAdmin(payload, env) : null };
  }

  it.each([
    ["no role claim", {}, false],
    ["metadata.role admin", { metadata: { role: "admin" } }, true],
    ["publicMetadata.role admin", { publicMetadata: { role: "admin" } }, true],
    [
      "metadata.role member shadowing publicMetadata admin",
      { metadata: { role: "member" }, publicMetadata: { role: "admin" } },
      false,
    ],
    [
      "metadata.role null shadowing publicMetadata admin",
      { metadata: { role: null }, publicMetadata: { role: "admin" } },
      false,
    ],
    [
      "a metadata string, falling through to publicMetadata",
      { metadata: "admin", publicMetadata: { role: "admin" } },
      true,
    ],
    [
      "metadata without a role, falling through to publicMetadata",
      { metadata: {}, publicMetadata: { role: "admin" } },
      true,
    ],
    ["a non-string role", { metadata: { role: ["admin"] } }, false],
    ["the org role", { o: { rol: "admin" } }, false],
  ])("%s decides admin=%s", async (_label, claims, admin) => {
    expect((await verifyAndDecide(claims)).admin).toBe(admin);
  });

  it("keeps the name claims a reader's display name is built from", async () => {
    const { payload } = await verifyAndDecide({
      name: "Ada L",
      first_name: "Ada",
      last_name: "L",
      given_name: "A",
      family_name: "Lov",
      username: "ada",
    });
    expect(payload).toMatchObject({
      sub: "user_9",
      iss: issuer,
      name: "Ada L",
      first_name: "Ada",
      last_name: "L",
      given_name: "A",
      family_name: "Lov",
      username: "ada",
    });
  });

  it("rejects a token that is not valid yet", async () => {
    const { payload } = await verifyAndDecide({
      nbf: Math.floor(Date.now() / 1000) + 600,
    });
    expect(payload).toBeNull();
  });
});
