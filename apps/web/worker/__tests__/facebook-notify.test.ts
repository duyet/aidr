import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildFacebookDigest,
  buildFacebookStory,
  facebookEnabled,
  facebookEnNotifier,
  facebookGraphVersion,
  facebookLink,
  facebookSiteOrigin,
} from "../notify/facebook.js";
import type { DailyDigest, StoryPayload } from "../notify/types.js";
import type { Env } from "../types.js";

afterEach(() => vi.unstubAllGlobals());

const digest: DailyDigest = {
  lang: "en",
  date: "2026-10-04",
  bullets: [
    { text: "A lab ships a small model", url: "https://example.test/abcd1234" },
    { text: "A second lab publishes the weights", url: null },
  ],
};

const story: StoryPayload = {
  id: "abcd1234deadbeef",
  url: "https://example.com/post",
  title: "A lab ships a small model",
  summary: "The weights are public. The benchmark is narrow.",
  image_url: "https://example.com/hotlink.jpg",
  category: "models",
  points: 10,
  comments: 2,
  rank_score: 8,
  llm_importance: 8,
  lang: "en",
};

function env(partial: Partial<Env> = {}): Env {
  return partial as Env;
}

describe("Facebook Page posts", () => {
  it("stays off until the token is set, and refuses a token with no Page", () => {
    expect(facebookEnabled(env())).toBe(false);
    expect(facebookEnabled(env({ FACEBOOK_PAGE_ID: "100" }))).toBe(false);
    expect(() =>
      facebookEnabled(env({ FACEBOOK_PAGE_ACCESS_TOKEN: "page-token" }))
    ).toThrow(/FACEBOOK_PAGE_ID is missing/);
    expect(
      facebookEnabled(
        env({
          FACEBOOK_PAGE_ID: "100",
          FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
        })
      )
    ).toBe(true);
    expect(facebookGraphVersion(env())).toBe("v26.0");
    expect(facebookGraphVersion(env({ FACEBOOK_GRAPH_VERSION: "v21.0" }))).toBe(
      "v21.0"
    );
    expect(() =>
      facebookGraphVersion(env({ FACEBOOK_GRAPH_VERSION: "latest" }))
    ).toThrow(/FACEBOOK_GRAPH_VERSION/);
    expect(facebookSiteOrigin(env())).toMatch(/^https:\/\//);
    expect(
      facebookSiteOrigin(env({ SITE_URL: "https://example.test/path" }))
    ).toBe("https://example.test");
  });

  it("posts the English day page as one link, without the publisher image", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: "111_222" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await facebookEnNotifier.sendDigest(
      env({
        FACEBOOK_PAGE_ID: "100",
        FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
        SITE_URL: "https://example.test",
      }),
      digest
    );
    expect(result).toEqual({ status: "sent", messageId: "111_222" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://graph.facebook.com/v26.0/100/feed");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer page-token");
    const body = JSON.parse(String(init.body)) as {
      message: string;
      link: string;
    };
    expect(body.link).toBe(
      facebookLink(
        "https://example.test/date/2026-10-04",
        "en",
        "digest-2026-10-04"
      )
    );
    expect(body.link).toContain("utm_source=facebook");
    expect(new URL(body.link).searchParams.get("lang")).toBe("en");
    expect(body.message).toContain("AI news today — 2026-10-04");
    expect(body.message).toContain("A lab ships a small model");
    expect(body.message).toContain("\n\nA second lab publishes the weights");
    expect(body.message).not.toMatch(/https?:\/\//);
    expect(body.message).not.toContain("…");
    expect(JSON.stringify(body)).not.toContain("page-token");
    expect(JSON.stringify(body)).not.toContain("hotlink");
  });

  it("attaches a trending story to its permalink on this install", () => {
    const post = buildFacebookStory(story);
    expect(post.link).toContain("utm_source=facebook");
    expect(post.link).toContain("abcd1234");
    expect(new URL(post.link).searchParams.get("lang")).toBe("en");
    expect(post.link).not.toContain("example.com");
    expect(post.message).toBe(
      [
        "A lab ships a small model",
        "The weights are public.",
        "The benchmark is narrow.",
      ].join("\n\n")
    );
  });

  it("posts the full summary as paragraphs and leaves a version number intact", () => {
    const summary = [
      "The lab released the weights under Apache-2.0.",
      "Training took 12 hours on one 8xH100 node.",
      "The reported score is 3.5 points above the previous 7B checkpoint.",
      "The paper names the data mix and the learning rate.",
    ].join(" ");
    const post = buildFacebookStory({
      ...story,
      title: "A lab ships a small model\nwith public weights",
      summary: `${summary}\n\nNo third-party image is attached.`,
    });
    expect(
      post.message.startsWith(
        "A lab ships a small model with public weights\n\n"
      )
    ).toBe(true);
    expect(post.message).toContain("3.5 points above");
    expect(post.message).toContain("No third-party image is attached.");
    expect(post.message).not.toContain("…");
    expect(post.message.length).toBeGreaterThan(summary.length);
  });

  it("keeps a story post to the headline and whole sentences within 600 characters", () => {
    const sentences = Array.from(
      { length: 30 },
      (_, i) => `Sentence number ${i} states one more fact about the release.`
    );
    const post = buildFacebookStory({ ...story, summary: sentences.join(" ") });
    expect(post.message.length).toBeLessThanOrEqual(600);
    const body = post.message.split("\n\n").slice(1);
    expect(body.length).toBeGreaterThan(3);
    for (const [i, paragraph] of body.entries()) {
      expect(paragraph).toBe(sentences[i]);
    }
  });

  it("keeps the headline even when it alone is over the cap", () => {
    const title = `${"word ".repeat(150)}end`;
    const post = buildFacebookStory({ ...story, title, summary: "" });
    expect(post.message).toBe(title);
  });

  it("keeps a Vietnamese post to whole sentences too", () => {
    const sentences = Array.from(
      { length: 30 },
      (_, i) => `Câu số ${i} nêu thêm một chi tiết về bản phát hành mới.`
    );
    const post = buildFacebookStory({
      ...story,
      lang: "vi",
      summary: sentences.join(" "),
    });
    expect(post.message.length).toBeLessThanOrEqual(600);
    expect(post.message.endsWith(".")).toBe(true);
  });

  it("does not retry a policy block, and does retry a rate limit", async () => {
    const page = env({
      FACEBOOK_PAGE_ID: "123456",
      FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: "blocked page-token", code: 368 },
            }),
            { status: 400 }
          )
      )
    );
    const blocked = await facebookEnNotifier.sendStory(page, story);
    expect(blocked.status).toBe("unknown");
    expect(blocked.error).not.toContain("page-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { message: "too many calls", code: 80001 },
            }),
            { status: 429 }
          )
      )
    );
    const limited = await facebookEnNotifier.sendDigest(page, digest);
    expect(limited.status).toBe("rejected");
  });

  it("treats a dropped connection as already possibly posted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      })
    );
    const result = await facebookEnNotifier.sendDigest(
      env({
        FACEBOOK_PAGE_ID: "123456",
        FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
      }),
      digest
    );
    expect(result.status).toBe("unknown");
  });

  it("refuses engagement bait before calling Facebook", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const bait = buildFacebookDigest({
      ...digest,
      bullets: [{ text: "Please like and share this launch", url: null }],
    });
    expect(bait.message).toMatch(/like and share/i);
    const result = await facebookEnNotifier.sendDigest(
      env({
        FACEBOOK_PAGE_ID: "123456",
        FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
      }),
      {
        ...digest,
        bullets: [{ text: "Please like and share this launch", url: null }],
      }
    );
    expect(result).toMatchObject({
      status: "unknown",
      error: "refused: engagement bait",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("a timeout with no answer", () => {
    const cfg = () =>
      env({
        FACEBOOK_PAGE_ID: "123456",
        FACEBOOK_PAGE_ACCESS_TOKEN: "page-token",
      });
    const stub = (feed: () => Response) => {
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") throw new Error("The operation timed out");
        return feed();
      });
      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    };
    const feedOf = (message: string, created: Date) =>
      new Response(
        JSON.stringify({
          data: [{ id: "123_9", message, created_time: created.toISOString() }],
        }),
        { status: 200 }
      );

    it("is sent when the Page feed already shows the post, with no second POST", async () => {
      const post = buildFacebookDigest(digest);
      const fetchMock = stub(() => feedOf(post.message, new Date()));
      const result = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(result).toEqual({ status: "sent", messageId: "123_9" });
      const posts = fetchMock.mock.calls.filter(
        (call) => (call[1] as RequestInit | undefined)?.method === "POST"
      );
      expect(posts).toHaveLength(1);
    });

    it("stays unknown, quiet and unretried when the feed does not show it", async () => {
      stub(() => feedOf("something else", new Date()));
      const result = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(result).toMatchObject({ status: "unknown", quiet: true });
      expect(result.error).toContain("not in the Page feed yet");
    });

    it("reads the feed after a 5xx too, since Facebook may have posted before failing", async () => {
      const post = buildFacebookDigest(digest);
      const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? new Response("bad gateway", { status: 502 })
          : feedOf(post.message, new Date())
      );
      vi.stubGlobal("fetch", fetchMock);
      const found = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(found).toEqual({ status: "sent", messageId: "123_9" });

      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init?: RequestInit) =>
          init?.method === "POST"
            ? new Response("bad gateway", { status: 502 })
            : feedOf("something else", new Date())
        )
      );
      const missing = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(missing).toMatchObject({
        status: "unknown",
        quiet: true,
      });
      expect(missing.error).toContain("Facebook 502");
    });

    it("ignores an older post with the same text", async () => {
      const post = buildFacebookDigest(digest);
      stub(() => feedOf(post.message, new Date(Date.now() - 3_600_000)));
      const result = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(result).toMatchObject({ status: "unknown" });
    });

    it("stays unknown when the token cannot read the feed", async () => {
      stub(
        () =>
          new Response(
            JSON.stringify({ error: { code: 200, message: "no permission" } }),
            { status: 403 }
          )
      );
      const result = await facebookEnNotifier.sendDigest(cfg(), digest);
      expect(result).toMatchObject({ status: "unknown", quiet: true });
      // The Graph answer names what the owner has to grant (#1142), instead of
      // a bare "not readable" that looks like a bug.
      expect(result.error).toContain(
        "feed not readable: Facebook 200: no permission"
      );
    });
  });
});
