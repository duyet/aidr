/**
 * A trending post always goes out, and never with the first-party share
 * card. These replay the story shapes that #804's first round dropped (a
 * story with no usable image and a publisher URL the preview rule refused)
 * and the album that one GIF used to collapse.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportDeliveryFailure } from "../bugsink.js";
import { MAX_MEDIA_URL_LENGTH } from "../media.js";
import { hydrateStory, type StoryRow } from "../notify/index.js";
import {
  fallbackReasonText,
  resolveStoryMedia,
  telegramNotifier,
} from "../notify/telegram.js";
import {
  resetAlertDedupe,
  resetMediaHostHealth,
} from "../notify/telegram-host-health.js";
import type { Env } from "../types.js";

beforeEach(() => {
  resetMediaHostHealth();
  resetAlertDedupe();
});

vi.mock("../bugsink.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../bugsink.js")>()),
  reportDeliveryFailure: vi.fn(async () => {}),
}));

const ENV = { TELEGRAM_BOT_TOKEN: "token", TELEGRAM_CHAT_ID: "chat" } as Env;

const row = (over: Partial<StoryRow> = {}): StoryRow => ({
  id: "e549b0f1aa22bb33cc44dd55ee66ff77",
  url: "https://example.com/story",
  title: "A story",
  summary: "A summary.",
  image_url: null,
  media_manifest: null,
  category: "llm",
  points: 10,
  comments: 2,
  rank_score: 30,
  llm_importance: 9,
  lang: "en",
  ...over,
});

function stubTelegram(
  answer: object = { ok: true, result: { message_id: 7 } }
) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify(answer), { status: 200 })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const calls = (fetchMock: ReturnType<typeof stubTelegram>) =>
  fetchMock.mock.calls.map((call) => {
    const [url, init] = call as unknown as [string, RequestInit];
    return {
      method: url.split("/").pop(),
      body: JSON.parse(String(init.body)),
    };
  });

beforeEach(() => vi.mocked(reportDeliveryFailure).mockClear());
afterEach(() => vi.unstubAllGlobals());

describe("story image quality", () => {
  it("drops a logo and a thumbnail from the gallery and keeps a real photo", () => {
    const media = resolveStoryMedia(
      hydrateStory(
        row({
          media_manifest: JSON.stringify({
            assets: [
              { type: "image", url: "https://cdn.example/thumb-300x200.jpg" },
              { type: "image", url: "https://cdn.example/cover-1200x800.jpg" },
            ],
          }),
        })
      )
    );
    expect(media.gallery).toEqual(["https://cdn.example/cover-1200x800.jpg"]);
    expect(media.dropped.map((d) => d.code)).toEqual(["image:too_small"]);
  });
});

// The text of each reason is what the owner alert, the sent row's last_error
// and the telegram_story_fallback log line carry, so log searches and
// telegram-swap-card's `includes("sendPhoto:")` depend on it staying put.
describe("a fallback reason reads as it is logged", () => {
  it.each([
    [
      { code: "gallery:image:first_party_card", host: "aidr.today" },
      "gallery:image:first_party_card@aidr.today",
    ],
    [{ code: "video:plan_failed", detail: "boom" }, "video:plan_failed:boom"],
    [{ code: "video:oversized" }, "video:oversized"],
    [
      { code: "video:host_rejected", host: "cdn.example" },
      "video:host_rejected@cdn.example",
    ],
    [
      {
        code: "sendVideo",
        host: "cdn.example",
        detail: "wrong file identifier",
      },
      "sendVideo@cdn.example:wrong file identifier",
    ],
    [
      {
        code: "sendMediaGroup(video)",
        host: "cdn.example,img.example",
        detail: "Bad Request",
      },
      "sendMediaGroup(video)@cdn.example,img.example:Bad Request",
    ],
    [
      { code: "upload:download_http_403", host: "img.example" },
      "upload:download_http_403@img.example",
    ],
    [
      {
        code: "sendPhoto(upload)",
        detail: "Bad Request: IMAGE_PROCESS_FAILED",
      },
      "sendPhoto(upload):Bad Request: IMAGE_PROCESS_FAILED",
    ],
    [
      {
        code: "sendPhoto",
        host: "img.example",
        detail: "media guard: image:missing",
      },
      "sendPhoto:media guard: image:missing@img.example",
    ],
    [
      {
        code: "sendMediaGroup",
        host: "a.example+b.example",
        detail: "Bad Request",
      },
      "sendMediaGroup:Bad Request@a.example+b.example",
    ],
    [{ code: "photo:none_sent" }, "photo:none_sent"],
    [{ code: "preview:no_publisher_url" }, "preview:no_publisher_url"],
  ])("%o reads %s", (reason, text) => {
    expect(fallbackReasonText(reason)).toBe(text);
  });
});

describe("a plain-http story image", () => {
  it("is sent over https instead of dropped as unsafe_url", async () => {
    const fetchMock = stubTelegram();
    const story = hydrateStory(
      row({ image_url: "http://img.example/pics/lead.jpg" })
    );

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "7" });
    const [photo] = calls(fetchMock);
    expect(photo?.method).toBe("sendPhoto");
    expect(photo?.body.photo).toBe("https://img.example/pics/lead.jpg");
    expect(reportDeliveryFailure).not.toHaveBeenCalled();
  });

  it("names the host of an image the guard still refuses", () => {
    const story = hydrateStory(
      row({ image_url: "https://img.example/pics/anim.gif" })
    );
    expect(resolveStoryMedia(story).dropped.map(fallbackReasonText)).toEqual([
      "image:unsupported_type:gif@img.example",
    ]);
  });
});

describe("a story image Telegram and the Worker both got a 400 for (#1144)", () => {
  // images.ft.com answers 400 "A valid source is required" for the URL as
  // stored (Techmeme story, 12-02). The send path adds the source back.
  it("is sent with the source FT's image service requires", () => {
    const stored =
      "https://images.ft.com/v3/image/raw/https%3A%2F%2Fcms-image-bucket-productionv3-ap-northeast-1-a7d2.s3.ap-northeast-1.amazonaws.com%2Fimages%2F7%2F9%2F7%2F7%2F13517797-1-eng-GB%2Fe33e8601899c-1h.jpg?dpr=2&fit=cover&format=jpg&gravity=faces&height=630&quality=medium&width=1260";
    const { gallery, dropped } = resolveStoryMedia(
      hydrateStory(row({ image_url: stored }))
    );
    expect(dropped).toEqual([]);
    expect(gallery).toHaveLength(1);
    expect(new URL(gallery[0]).searchParams.get("source")).toBe("nar-cms");
  });
});

describe("an imageless story is never lost", () => {
  it("posts an http publisher page as the preview", async () => {
    const fetchMock = stubTelegram();
    const story = hydrateStory(
      row({ url: "http://richg42.blogspot.com/2026/10/bc7-encoder.html" })
    );

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "7" });
    const [text] = calls(fetchMock);
    expect(calls(fetchMock)).toHaveLength(1);
    expect(text?.method).toBe("sendMessage");
    expect(text?.body.link_preview_options).toEqual({
      url: "http://richg42.blogspot.com/2026/10/bc7-encoder.html",
      prefer_large_media: true,
      show_above_text: true,
    });
    expect(JSON.stringify(fetchMock.mock.calls)).not.toMatch(/api\/og/);
  });

  it("reports a delivered imageless story with its publisher preview at info level", async () => {
    // Guards against Bugsink alerting on a correct #804 fallback (story
    // 76f3c65e, a Hugging Face paper with no image of its own).
    const fetchMock = stubTelegram();
    const story = hydrateStory(
      row({ url: "https://huggingface.co/papers/2610.18072" })
    );

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent" });
    expect(result.error).toBe("fallback ok: photo:no_usable_image");
    expect(calls(fetchMock)[0]?.body.link_preview_options.url).toBe(
      "https://huggingface.co/papers/2610.18072"
    );
    expect(reportDeliveryFailure).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[3]).toBe("info");
  });

  it("posts text with the preview off when the publisher URL canonicalizes to empty", async () => {
    // An overlong URL hydrates to "" (`canonicalizeMediaUrl` -> null). The
    // aidr page cannot stand in: its og:image is the share card.
    const fetchMock = stubTelegram();
    const story = hydrateStory(
      row({
        url: `https://example.com/${"a".repeat(MAX_MEDIA_URL_LENGTH)}`,
      })
    );
    expect(story.url).toBe("");

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "7" });
    expect(result.error).toBe(
      "fallback ok: photo:no_usable_image; preview:no_publisher_url"
    );
    const sent = calls(fetchMock);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.method).toBe("sendMessage");
    expect(sent[0]?.body.link_preview_options).toEqual({ is_disabled: true });
    expect(JSON.stringify(fetchMock.mock.calls)).not.toMatch(/api\/og/);
    expect(reportDeliveryFailure).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[3]).toBeUndefined();
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[2]).toEqual({
      channel: "telegram",
      kind: "story_media",
    });
  });

  it("reports a story whose text fallback Telegram refused too", async () => {
    stubTelegram({ ok: false, description: "Bad Request: chat not found" });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result.status).toBe("rejected");
    expect(reportDeliveryFailure).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[1]).toContain(
      "photo:no_usable_image"
    );
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[3]).toBeUndefined();
  });
});

describe("a media rejection names the host Telegram refused", () => {
  const manifest = (urls: string[]) =>
    JSON.stringify({ assets: urls.map((url) => ({ type: "image", url })) });

  it("tags the single-photo and album reasons with the image host", async () => {
    stubTelegram({
      ok: false,
      description: "Bad Request: wrong file identifier",
    });
    await telegramNotifier.sendStory(
      ENV,
      hydrateStory(row({ image_url: "https://cdn.example/lead.jpg" }))
    );
    await telegramNotifier.sendStory(
      ENV,
      hydrateStory(
        row({
          media_manifest: manifest([
            "https://a.example/1.jpg",
            "https://b.example/2.jpg",
          ]),
        })
      )
    );
    const reasons = vi
      .mocked(reportDeliveryFailure)
      .mock.calls.map((call) => String(call[1]));
    expect(reasons[0]).toContain(
      "sendPhoto:Bad Request: wrong file identifier@cdn.example"
    );
    expect(reasons[1]).toContain(
      "sendMediaGroup:Bad Request: wrong file identifier@a.example+b.example"
    );
  });
});

describe("a Telegram 429", () => {
  it("is retryable and stops the fallback chain instead of spending an attempt", async () => {
    const fetchMock = stubTelegram({
      ok: false,
      error_code: 429,
      description: "Too Many Requests: retry after 5",
      parameters: { retry_after: 5 },
    });
    const result = await telegramNotifier.sendStory(
      ENV,
      hydrateStory(row({ image_url: "https://img.example/lead.jpg" }))
    );
    expect(result).toMatchObject({ status: "deferred" });
    expect(result.error).toContain("retry after 5");
    expect(calls(fetchMock)).toHaveLength(1);
  });
});

describe("a Telegram 429 after a photo rejection", () => {
  it("still reports the lost picture as not posted, with no fallback note", async () => {
    const answers: Record<string, object> = {
      sendPhoto: {
        ok: false,
        description: "Bad Request: wrong file identifier",
      },
      sendMessage: {
        ok: false,
        error_code: 429,
        description: "Too Many Requests: retry after 5",
      },
    };
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(JSON.stringify(answers[url.split("/").pop() as string]), {
          status: 200,
        })
    );
    vi.stubGlobal("fetch", fetchMock);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await telegramNotifier.sendStory(
      ENV,
      hydrateStory(row({ image_url: "https://cdn.example/lead.jpg" }))
    );

    expect(result).toMatchObject({ status: "deferred" });
    expect(result.error).toBe("Too Many Requests: retry after 5");
    expect(reportDeliveryFailure).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[1]).toBe(
      "telegram story e549b0f1 not posted: sendPhoto:Bad Request: wrong file identifier@cdn.example; photo:none_sent"
    );
    expect(vi.mocked(reportDeliveryFailure).mock.calls[0]?.[3]).toBeUndefined();
    expect(
      warn.mock.calls.some((c) =>
        String(c[0]).includes("telegram_story_fallback")
      )
    ).toBe(false);
    vi.restoreAllMocks();
  });
});

describe("an album drops only the items Telegram cannot take", () => {
  const manifest = (urls: string[]) =>
    JSON.stringify({
      assets: urls.map((url) => ({ type: "image", url })),
    });

  it("sends the album without the GIF", async () => {
    const fetchMock = stubTelegram({ ok: true, result: [{ message_id: 8 }] });
    const story = hydrateStory(
      row({
        media_manifest: manifest([
          "https://img.example/one.jpg",
          "https://img.example/loop.gif",
          "https://img.example/two.png",
        ]),
      })
    );

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "8" });
    const sent = calls(fetchMock);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.method).toBe("sendMediaGroup");
    expect(
      sent[0]?.body.media.map((item: { media: string }) => item.media)
    ).toEqual(["https://img.example/one.jpg", "https://img.example/two.png"]);
    expect(sent[0]?.body.media[0].caption).toBeTruthy();
    expect(result.error).toBe(
      "fallback ok: gallery:image:unsupported_type:gif@img.example"
    );
  });

  it("sends one photo when the GIF leaves a single image", async () => {
    const fetchMock = stubTelegram();
    const story = hydrateStory(
      row({
        media_manifest: manifest([
          "https://img.example/loop.gif",
          "https://img.example/one.jpg",
        ]),
      })
    );

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "7" });
    const sent = calls(fetchMock);
    expect(sent.map((call) => call.method)).toEqual(["sendPhoto"]);
    expect(sent[0]?.body.photo).toBe("https://img.example/one.jpg");
  });
});
