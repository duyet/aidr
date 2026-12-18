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
    expect(response?.headers.get("Cache-Control")).toContain("s-maxage=604800");
    expect(response?.headers.get("Vary")).toBe("Accept-Language");
  });

  it("keeps a language-cookie redirect in the browser only", () => {
    const response = edgeLangRedirect(
      new Request("https://aidr.today/api/feed", {
        headers: { Cookie: "news_lang=vi" },
      })
    );
    expect(response?.headers.get("Location")).toBe(
      "https://aidr.today/api/feed?lang=vi"
    );
    expect(response?.headers.get("Cache-Control")).toBe(
      "private, max-age=604800"
    );
    expect(response?.headers.get("Vary")).toBeNull();
  });

  it("leaves a canonical language URL alone", () => {
    expect(
      edgeLangRedirect(new Request("https://aidr.today/?lang=en"))
    ).toBeNull();
  });

  it("does not pin a language onto a private page", () => {
    expect(
      edgeLangRedirect(new Request("https://aidr.today/sign-in"))
    ).toBeNull();
  });
});
