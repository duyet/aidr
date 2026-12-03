import { describe, expect, it } from "vitest";
import { withSecurityHeaders } from "./security-headers";

const html = (headers: Record<string, string> = {}) =>
  new Response("<html></html>", {
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });

describe("withSecurityHeaders", () => {
  it("enforces frame-ancestors on its own, since report-only cannot", () => {
    const out = withSecurityHeaders(html());
    expect(out.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'self'"
    );
    expect(out.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("keeps the full policy report-only so no page breaks", () => {
    const out = withSecurityHeaders(html());
    const policy = out.headers.get("content-security-policy-report-only");
    expect(policy).toContain("default-src 'self'");
    expect(policy).toContain("https://www.googletagmanager.com");
    expect(policy).toContain("https://www.youtube-nocookie.com");
    expect(out.headers.get("content-security-policy")).not.toContain(
      "default-src"
    );
  });

  it("never sets HSTS", () => {
    expect(
      withSecurityHeaders(html()).headers.get("strict-transport-security")
    ).toBeNull();
  });

  it("keeps a stricter referrer policy a private page already set", () => {
    expect(
      withSecurityHeaders(
        html({ "referrer-policy": "no-referrer" })
      ).headers.get("referrer-policy")
    ).toBe("no-referrer");
    expect(withSecurityHeaders(html()).headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin"
    );
  });

  it("leaves JSON, XML and other non-HTML responses alone", () => {
    for (const type of ["application/json", "application/xml", "image/png"]) {
      const res = new Response("x", { headers: { "content-type": type } });
      expect(withSecurityHeaders(res)).toBe(res);
    }
  });

  it("keeps status, body and other headers", async () => {
    const out = withSecurityHeaders(
      new Response("gone", {
        status: 404,
        headers: { "content-type": "text/html", "x-keep": "1" },
      })
    );
    expect(out.status).toBe(404);
    expect(out.headers.get("x-keep")).toBe("1");
    expect(await out.text()).toBe("gone");
  });
});
