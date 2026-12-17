import { describe, expect, it } from "vitest";
import { APP_SHORT_PATH, IOS_APP_STORE_URL } from "../../src/lib/site.js";
import { appShortLinkResponse } from "../app-short-link.js";

describe("aidr.today/app", () => {
  it("is the path the Worker serves", () => {
    expect(APP_SHORT_PATH).toBe("/app");
  });

  it("redirects to the App Store listing, never cached", () => {
    const res = appShortLinkResponse();
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(IOS_APP_STORE_URL);
    expect(IOS_APP_STORE_URL).toBe(
      "https://apps.apple.com/us/app/ai-dr-daily-ai-news/id6840882766"
    );
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
  });
});
