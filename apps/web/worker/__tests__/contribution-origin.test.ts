import { describe, expect, it } from "vitest";
import {
  emailDomain,
  resolveContributionOrigin,
} from "../contribution-origin.js";

describe("resolveContributionOrigin", () => {
  it("keeps an iPhone share inside the ios prefix and records the version", () => {
    expect(
      resolveContributionOrigin({
        channel: "http",
        claimed: "ios.share",
        clientHeader: "ios/0.1.49+628",
      })
    ).toEqual({
      origin: "ios.share",
      detail: JSON.stringify({
        client: "ios-app",
        version: "0.1.49+628",
        surface: "share",
      }),
    });
  });

  it("does not let a browser claim the iPhone app", () => {
    expect(
      resolveContributionOrigin({
        channel: "http",
        claimed: "ios.share",
        clientHeader: null,
      }).origin
    ).toBe("web");
  });

  it("accepts a future ios surface without a schema change", () => {
    expect(
      resolveContributionOrigin({
        channel: "http",
        claimed: "ios.widget",
        clientHeader: "ios/0.1.50",
      }).origin
    ).toBe("ios.widget");
  });

  it("marks a forwarded letter apart from a direct one", () => {
    expect(
      resolveContributionOrigin({
        channel: "email",
        forwarded: true,
        fromDomain: "gmail.com",
      })
    ).toEqual({
      origin: "email.forward",
      detail: JSON.stringify({ mailbox: "submit", from_domain: "gmail.com" }),
    });
  });
});

describe("emailDomain", () => {
  it("reads the domain and drops the mailbox", () => {
    expect(emailDomain("Ada <ada@example.com>")).toBe("example.com");
    expect(emailDomain("not-an-email")).toBeNull();
  });
});
