import { describe, expect, it } from "vitest";
import {
  AASA_BODY,
  AASA_PATH,
  aasaResponse,
} from "../apple-app-site-association";

describe("apple-app-site-association", () => {
  it("serves the webcredentials JSON the iOS app needs", async () => {
    const res = aasaResponse("GET");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("Cache-Control")).toContain("max-age");
    expect(await res.json()).toEqual({
      webcredentials: { apps: ["P4A6CR6C3X.oneni.aidr.app"] },
    });
    expect(AASA_PATH).toBe("/.well-known/apple-app-site-association");
  });

  it("sends no body on HEAD", async () => {
    const res = aasaResponse("HEAD");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(AASA_BODY.length).toBeGreaterThan(0);
  });
});
