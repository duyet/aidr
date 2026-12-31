import { describe, expect, it } from "vitest";
import { edgeLangRedirect } from "./edge-lang-redirect";

describe("edgeLangRedirect", () => {
  it("sends a bare homepage to the shared language URL", () => {
    const response = edgeLangRedirect(
      new Request("https://aidr.today/", {
        headers: { "Accept-Language": "en" },
      })
    );
    expect(response?.status).toBe(307);
    expect(response?.headers.get("Location")).toBe(
      "https://aidr.today/?lang=en"
    );
    // Search Console would list the homepage as excluded by noindex.
    expect(response?.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("follows the language cookie", () => {
    const response = edgeLangRedirect(
      new Request("https://aidr.today/", {
        headers: { Cookie: "news_lang=vi" },
      })
    );
    expect(response?.headers.get("Location")).toBe(
      "https://aidr.today/?lang=vi"
    );
  });

  it.each<[string, Record<string, string>]>([
    ["Accept-Language", { "Accept-Language": "en" }],
    ["the language cookie", { Cookie: "news_lang=vi" }],
    ["the default", {}],
  ])("never caches a redirect chosen by %s", (_, headers) => {
    const response = edgeLangRedirect(
      new Request("https://aidr.today/", { headers })
    );
    expect(response?.status).toBe(307);
    expect(response?.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("leaves a canonical language URL alone", () => {
    expect(
      edgeLangRedirect(new Request("https://aidr.today/?lang=en"))
    ).toBeNull();
  });

  it("leaves an API or feed body where the client asked for it", () => {
    expect(
      edgeLangRedirect(new Request("https://aidr.today/api/public"))
    ).toBeNull();
    expect(
      edgeLangRedirect(new Request("https://aidr.today/feed.xml"))
    ).toBeNull();
  });

  it("does not pin a language onto a private page", () => {
    expect(
      edgeLangRedirect(new Request("https://aidr.today/sign-in"))
    ).toBeNull();
  });
});
