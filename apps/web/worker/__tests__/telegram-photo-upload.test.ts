/**
 * Telegram could not fetch a story photo by URL (AIDR-28/29): the Worker
 * downloads it and uploads the bytes before the story falls back to text.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportDeliveryFailure } from "../bugsink.js";
import { hydrateStory, type StoryRow } from "../notify/index.js";
import { telegramNotifier } from "../notify/telegram.js";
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
const IMAGE = "https://img.example/pics/lead.jpg?sig=secret-token&w=1200";
const URL_REJECTED = {
  ok: false,
  error_code: 400,
  description: "Bad Request: failed to get HTTP URL content",
};

const row = (over: Partial<StoryRow> = {}): StoryRow => ({
  id: "ae6e4921aa22bb33cc44dd55ee66ff77",
  url: "https://example.com/story",
  title: "A story",
  summary: "A summary.",
  image_url: IMAGE,
  media_manifest: null,
  category: "llm",
  points: 10,
  comments: 2,
  rank_score: 30,
  llm_importance: 9,
  lang: "en",
  ...over,
});

const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status });
const posted = (id = 7) => json({ ok: true, result: { message_id: id } });
const jpeg = (bytes = 2048, headers: Record<string, string> = {}) =>
  new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": "image/jpeg", ...headers },
  });

interface Call {
  url: string;
  method: string;
  init: RequestInit;
}

/** Telegram answers come from `telegram` in order; any other URL is the
 *  image host and answers with `image`. */
function stubNetwork(opts: { telegram: Response[]; image?: () => Response }) {
  const telegram = [...opts.telegram];
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      const isTelegram = url.startsWith("https://api.telegram.org/");
      calls.push({
        url,
        method: isTelegram ? (url.split("/").pop() as string) : "image",
        init,
      });
      if (isTelegram) {
        const next = telegram.shift();
        if (!next) throw new Error(`unexpected Telegram call: ${url}`);
        return next;
      }
      if (!opts.image) throw new Error(`unexpected image fetch: ${url}`);
      return opts.image();
    })
  );
  return calls;
}

const methods = (calls: Call[]) => calls.map((call) => call.method);

beforeEach(() => vi.mocked(reportDeliveryFailure).mockClear());
afterEach(() => vi.unstubAllGlobals());

describe("story photo upload after a URL fetch rejection", () => {
  it("uploads the downloaded image and posts the story once", async () => {
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(55)],
      image: () => jpeg(),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result).toMatchObject({ status: "sent", messageId: "55" });
    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendPhoto"]);
    const upload = calls[2]?.init.body;
    expect(upload).toBeInstanceOf(FormData);
    const form = upload as FormData;
    expect(form.get("chat_id")).toBe("chat");
    expect(form.get("photo")).toBeInstanceOf(Blob);
    expect(String(form.get("caption"))).toContain("A story");
    expect(JSON.parse(String(form.get("reply_markup")))).toHaveProperty(
      "inline_keyboard"
    );
    expect(result.error).toBe(
      "fallback ok: sendPhoto:Bad Request: failed to get HTTP URL content@img.example"
    );
  });

  it("falls back to text with every reason kept when the download fails too", async () => {
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(56)],
      image: () => new Response("forbidden", { status: 403 }),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result).toMatchObject({ status: "sent", messageId: "56" });
    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendMessage"]);
    expect(result.error).toBe(
      "fallback ok: sendPhoto:Bad Request: failed to get HTTP URL content@img.example; upload:download_http_403@img.example; photo:none_sent"
    );
  });

  it("falls back to text when the upload is rejected as well", async () => {
    const calls = stubNetwork({
      telegram: [
        json(URL_REJECTED, 400),
        json(
          {
            ok: false,
            error_code: 400,
            description: "Bad Request: IMAGE_PROCESS_FAILED",
          },
          400
        ),
        posted(57),
      ],
      image: () => jpeg(),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result).toMatchObject({ status: "sent", messageId: "57" });
    expect(methods(calls)).toEqual([
      "sendPhoto",
      "image",
      "sendPhoto",
      "sendMessage",
    ]);
    expect(result.error).toContain(
      "sendPhoto(upload):Bad Request: IMAGE_PROCESS_FAILED; photo:none_sent"
    );
  });

  it("never sends again after an upload with no usable answer", async () => {
    const calls = stubNetwork({
      telegram: [
        json(URL_REJECTED, 400),
        new Response("<html>502</html>", { status: 502 }),
      ],
      image: () => jpeg(),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result).toMatchObject({ status: "unknown" });
    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendPhoto"]);
  });

  it("does not download when Telegram's answer is not about the URL", async () => {
    const calls = stubNetwork({
      telegram: [
        json(
          {
            ok: false,
            error_code: 400,
            description: "Bad Request: chat not found",
          },
          400
        ),
        posted(58),
      ],
    });

    await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(methods(calls)).toEqual(["sendPhoto", "sendMessage"]);
  });

  it("does not download when the first send has no usable answer", async () => {
    const calls = stubNetwork({
      telegram: [new Response("<html>502</html>", { status: 502 })],
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(result).toMatchObject({ status: "unknown" });
    expect(methods(calls)).toEqual(["sendPhoto"]);
  });

  it.each([
    [
      "not an image",
      () =>
        new Response("<html></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
      "upload:not_a_photo",
    ],
    [
      "over the upload cap",
      () => jpeg(16, { "content-length": String(11 * 1024 * 1024) }),
      "upload:too_large",
    ],
    ["empty", () => jpeg(0), "upload:empty"],
  ])(
    "skips the upload when the download is %s",
    async (_name, image, reason) => {
      const calls = stubNetwork({
        telegram: [json(URL_REJECTED, 400), posted(59)],
        image,
      });

      const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

      expect(methods(calls)).toEqual(["sendPhoto", "image", "sendMessage"]);
      expect(result.error).toContain(reason);
    }
  );

  it("stops reading a body that outgrows the cap without a content-length", async () => {
    const chunk = new Uint8Array(4 * 1024 * 1024);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(chunk);
      },
    });
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(60)],
      image: () =>
        new Response(stream, {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendMessage"]);
    expect(result.error).toContain("upload:too_large");
  });

  it("does not follow a redirect to a private host", async () => {
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(61)],
      image: () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://169.254.169.254/latest/meta-data" },
        }),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendMessage"]);
    expect(result.error).toContain("upload:download_failed");
  });

  it("keeps image URLs and their query strings out of logs and Bugsink", async () => {
    stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(62)],
      image: () => new Response("nope", { status: 500 }),
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warns = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    const everything = JSON.stringify([
      errors.mock.calls,
      warns.mock.calls,
      vi.mocked(reportDeliveryFailure).mock.calls,
      result,
    ]);
    expect(everything).not.toContain("secret-token");
    expect(everything).not.toContain("sig=");
    expect(everything).not.toContain("lead.jpg");
    expect(reportDeliveryFailure).toHaveBeenCalledTimes(1);
    errors.mockRestore();
    warns.mockRestore();
  });
});

/** A PNG signature and IHDR chunk, which is all the size check reads. */
function png(width: number, height: number) {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x89504e47);
  view.setUint32(4, 0x0d0a1a0a);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return new Response(bytes, {
    status: 200,
    headers: { "content-type": "image/png" },
  });
}

describe("a downloaded photo outside sendPhoto's dimension limits", () => {
  it.each([
    ["sides add up past 10000", 6000, 4001, "image_dimensions_exceeded"],
    ["ratio is past 20", 2100, 100, "image_aspect_exceeded"],
    ["a side is zero", 0, 100, "image_dimensions_unknown"],
  ])("is not uploaded when the %s", async (_name, width, height, reason) => {
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(70)],
      image: () => png(width, height),
    });

    const result = await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendMessage"]);
    expect(result.error).toContain(`upload:${reason}@img.example`);
  });

  it("is uploaded when it sits exactly on the ratio limit", async () => {
    const calls = stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(71)],
      image: () => png(9500, 475),
    });

    await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    expect(methods(calls)).toEqual(["sendPhoto", "image", "sendPhoto"]);
  });

  it("gives way to the next image, and its host is not written off", async () => {
    const story = hydrateStory(
      row({
        media_manifest: JSON.stringify({
          version: 1,
          assets: ["tall", "good"].map((name) => ({
            type: "image",
            url: `https://img.example/pics/${name}.png`,
          })),
        }),
      })
    );
    const calls = stubNetwork({
      telegram: [
        json(URL_REJECTED, 400), // album
        json(URL_REJECTED, 400), // first image
        posted(72), // second image
      ],
      image: () => png(500, 12000),
    });

    const result = await telegramNotifier.sendStory(ENV, story);

    expect(result).toMatchObject({ status: "sent", messageId: "72" });
    expect(methods(calls)).toEqual([
      "sendMediaGroup",
      "sendPhoto",
      "image",
      "sendPhoto",
    ]);
    expect(String(calls[3]?.init.body)).toContain("good.png");

    const next = stubNetwork({ telegram: [posted(73)] });
    await telegramNotifier.sendStory(ENV, hydrateStory(row()));
    expect(methods(next)).toEqual(["sendPhoto"]);
  });
});

describe("a host Telegram and the Worker were both refused by", () => {
  const second = () =>
    hydrateStory(
      row({
        id: "bb6e4921aa22bb33cc44dd55ee66ff77",
        image_url: "https://img.example/pics/other.jpg",
      })
    );

  it("is skipped for the next story: no Bot API call, no download", async () => {
    stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(60)],
      image: () => new Response("forbidden", { status: 400 }),
    });
    await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    const calls = stubNetwork({ telegram: [posted(61)] });
    const result = await telegramNotifier.sendStory(ENV, second());

    expect(methods(calls)).toEqual(["sendMessage"]);
    expect(result).toMatchObject({ status: "sent", messageId: "61" });
    expect(result.error).toContain("gallery:image:host_rejected@img.example");
  });

  it("raises no error-level alert when the story still went out as text, and alerts once", async () => {
    stubNetwork({
      telegram: [json(URL_REJECTED, 400), posted(62)],
      image: () => new Response("forbidden", { status: 400 }),
    });
    await telegramNotifier.sendStory(ENV, hydrateStory(row()));
    stubNetwork({ telegram: [posted(63)] });
    await telegramNotifier.sendStory(ENV, second());

    const reports = vi.mocked(reportDeliveryFailure).mock.calls;
    expect(reports).toHaveLength(1);
    expect(reports[0]?.[3]).toBe("info");
  });

  it("is not remembered when only the file was too big", async () => {
    stubNetwork({
      telegram: [
        json({ ok: false, description: "Bad Request: file is too big" }, 400),
        posted(64),
      ],
      image: () => jpeg(),
    });
    await telegramNotifier.sendStory(ENV, hydrateStory(row()));

    const calls = stubNetwork({ telegram: [posted(65)] });
    await telegramNotifier.sendStory(ENV, second());
    expect(methods(calls)).toEqual(["sendPhoto"]);
  });
});
