import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  announcementImageUrl,
  isOfficialPost,
  resolveAnnouncementImages,
  resolveAnnouncements,
} from "../model-releases/announcements.js";

const migration = (name: string) =>
  readFileSync(new URL(`../../migrations/${name}`, import.meta.url), "utf8");

const NOW = Date.parse("2026-12-11T09:00:00Z") / 1000;
const DAY = 86400;

function d1() {
  const raw = new DatabaseSync(":memory:");
  for (const name of [
    "0001_init.sql",
    "0005_duplicate_of.sql",
    "0090_model_releases.sql",
    "0099_model_release_benchmarks.sql",
    "0101_model_release_history.sql",
    "0102_model_anyrouter.sql",
    "0103_model_announcement.sql",
    "0115_model_announcement_image.sql",
  ])
    raw.exec(migration(name));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...next: unknown[]) => statement(sql, next),
    all: async () => ({ results: raw.prepare(sql).all(...(args as never[])) }),
    run: async () => raw.prepare(sql).run(...(args as never[])),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { run: () => Promise<unknown> }[]) => {
      for (const s of list) await s.run();
      return [];
    },
  } as unknown as D1Database;
  const model = (
    key: string,
    org: string,
    name: string,
    over: { source_url?: string; released_at?: number } = {}
  ) =>
    raw
      .prepare(
        `INSERT INTO model_releases (key, name, family, org, released_at, api_url, source_url, first_seen_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'https://openrouter.ai/x', ?, 0, 0)`
      )
      .run(
        key,
        name,
        name,
        org,
        over.released_at ?? NOW - 3 * DAY,
        over.source_url ?? null
      );
  const item = (
    id: string,
    url: string,
    title: string,
    over: { status?: string; published_at?: number } = {}
  ) =>
    raw
      .prepare(
        `INSERT INTO items (id, source_id, url, title, published_at, fetched_at, status)
         VALUES (?, 's', ?, ?, ?, 0, ?)`
      )
      .run(
        id,
        url,
        title,
        over.published_at ?? NOW - 3 * DAY,
        over.status ?? "merged"
      );
  const stored = () =>
    Object.fromEntries(
      (
        raw
          .prepare("SELECT key, announcement_url FROM model_releases")
          .all() as { key: string; announcement_url: string | null }[]
      ).map((r) => [r.key, r.announcement_url])
    );
  return { raw, db, model, item, stored };
}

describe("isOfficialPost", () => {
  it.each([
    ["OpenAI", "https://openai.com/index/introducing-gpt-6-3/"],
    ["Anthropic", "https://www.anthropic.com/news/claude-5"],
    [
      "Google DeepMind, Google Research",
      "https://blog.google/technology/ai/gemini-4/",
    ],
    ["google", "https://deepmind.google/models/gemma/"],
    ["Qwen", "https://qwenlm.github.io/blog/qwen4/"],
    ["Alibaba", "https://qwen.ai/blog?id=qwen4"],
    ["Meta AI", "https://ai.meta.com/blog/llama-4/"],
    ["Mistral AI", "https://mistral.ai/news/mistral-large-3"],
    ["Qwen", "https://huggingface.co/blog/qwen/qwen4"],
    ["ElevenLabs", "https://elevenlabs.io/blog/v4"],
  ])("accepts a post of %s at %s", (org, url) =>
    expect(isOfficialPost(org, url)).toBe(true)
  );

  it.each([
    ["OpenAI", "https://arxiv.org/abs/2601.00001"],
    ["OpenAI", "https://github.com/openai/gpt-oss"],
    ["OpenAI", "https://openai.com/"],
    ["OpenAI", "http://openai.com/index/x"],
    ["OpenAI", "https://anthropic.com/news/claude-5"],
    ["Qwen", "https://huggingface.co/Qwen/Qwen4-8B"],
    ["Qwen", "https://huggingface.co/blog/meta-llama/llama4"],
    ["Meta AI", "https://notopenai.com/index/x"],
    ["OpenAI", "https://evilopenai.com/index/x"],
    ["Acme", "https://other.example/post"],
    ["OpenAI", "not a url"],
  ])("rejects a post of %s at %s", (org, url) =>
    expect(isOfficialPost(org, url)).toBe(false)
  );
});

describe("resolveAnnouncements", () => {
  it("takes the history link when it is on the lab's own host", async () => {
    const { db, model, stored } = d1();
    model("a", "OpenAI", "GPT-6.3 Astra", {
      source_url: "https://openai.com/index/gpt-6-3/",
    });
    model("b", "OpenAI", "GPT-6.4", {
      source_url: "https://arxiv.org/abs/2601.00001",
    });
    expect(await resolveAnnouncements(db, NOW)).toBe(1);
    expect(stored()).toEqual({
      a: "https://openai.com/index/gpt-6-3/",
      b: null,
    });
  });

  it("falls back to the earliest stored item on the lab's host that names the model", async () => {
    const { db, model, item, stored } = d1();
    model("a", "Anthropic", "Claude Sonnet 5.5", {
      source_url: "https://arxiv.org/abs/2601.00001",
    });
    item(
      "press",
      "https://techcrunch.com/claude-5-5",
      "Claude Sonnet 5.5 is here",
      {
        status: "published",
      }
    );
    item(
      "late",
      "https://www.anthropic.com/news/claude-5-5-update",
      "Claude Sonnet 5.5 update",
      {
        published_at: NOW - DAY,
      }
    );
    item(
      "post",
      "https://www.anthropic.com/news/claude-sonnet-5-5",
      "Introducing Claude Sonnet 5.5"
    );
    expect(await resolveAnnouncements(db, NOW)).toBe(1);
    expect(stored().a).toBe("https://www.anthropic.com/news/claude-sonnet-5-5");
  });

  it("does not take another lab's post, a post before or long after the release, or a rejected item", async () => {
    const { db, model, item, stored } = d1();
    model("a", "Mistral AI", "Mistral Large 3");
    item(
      "other",
      "https://openai.com/index/mistral-large-3-vs",
      "Mistral Large 3 compared"
    );
    item("early", "https://mistral.ai/news/a", "Mistral Large 3 preview", {
      published_at: NOW - 10 * DAY,
    });
    item("late", "https://mistral.ai/news/b", "Mistral Large 3 one month on", {
      published_at: NOW + 20 * DAY,
    });
    item("rejected", "https://mistral.ai/news/c", "Mistral Large 3", {
      status: "rejected",
    });
    expect(await resolveAnnouncements(db, NOW)).toBe(0);
    expect(stored().a).toBeNull();
  });

  it("never searches for a name with no digit", async () => {
    const { db, model, item, stored } = d1();
    model("a", "Google", "Flash");
    item("post", "https://blog.google/technology/ai/flash/", "Flash is faster");
    expect(await resolveAnnouncements(db, NOW)).toBe(0);
    expect(stored().a).toBeNull();
  });

  it("keeps a stored value and writes nothing on a rerun", async () => {
    const { db, model, item, stored } = d1();
    model("a", "Anthropic", "Claude Sonnet 5.5");
    model("b", "OpenAI", "GPT-6.4", {
      source_url: "https://openai.com/index/gpt-6-4/",
    });
    item(
      "post",
      "https://www.anthropic.com/news/claude-sonnet-5-5",
      "Introducing Claude Sonnet 5.5"
    );
    expect(await resolveAnnouncements(db, NOW)).toBe(2);
    const first = stored();
    item(
      "again",
      "https://www.anthropic.com/news/other",
      "Claude Sonnet 5.5 notes",
      {
        published_at: NOW - 2 * DAY,
      }
    );
    expect(await resolveAnnouncements(db, NOW)).toBe(0);
    expect(stored()).toEqual(first);
  });
});

const POST = "https://openai.com/index/gpt-6-3/";
const PICTURE = "https://cdn.openai.com/gpt-6-3.png";
const html = (image: string) =>
  `<html><head><meta property="og:image" content="${image}"></head><body><img src="https://pbs.twimg.com/media/not-the-picture.jpg"></body></html>`;

describe("announcementImageUrl", () => {
  it("accepts the og:image of the announcement page, even from a CDN", () => {
    expect(announcementImageUrl(POST, { url: POST, html: html(PICTURE) })).toBe(
      PICTURE
    );
  });

  it("resolves a relative og:image onto the announcement page", () => {
    expect(
      announcementImageUrl(POST, {
        url: "https://www.openai.com/index/gpt-6-3",
        html: `<meta property="og:image" content="/images/gpt.png">`,
      })
    ).toBe("https://openai.com/images/gpt.png");
  });

  it("rejects an image the announcement page does not name as og:image", () => {
    expect(
      announcementImageUrl(POST, {
        url: POST,
        html: `<img src="${PICTURE}"><meta name="twitter:image" content="${PICTURE}">`,
      })
    ).toBeNull();
  });

  it("rejects an og:image that came from a different page", () => {
    expect(
      announcementImageUrl(POST, {
        url: "https://example.com/other-post",
        html: html(PICTURE),
      })
    ).toBeNull();
  });

  it("is null when the announcement is missing", () => {
    expect(announcementImageUrl(null, { url: POST, html: html(PICTURE) })).toBe(
      null
    );
    expect(announcementImageUrl(POST, null)).toBeNull();
  });
});

describe("resolveAnnouncementImages", () => {
  function images(raw: DatabaseSync) {
    return Object.fromEntries(
      (
        raw
          .prepare("SELECT key, announcement_image_url FROM model_releases")
          .all() as { key: string; announcement_image_url: string | null }[]
      ).map((r) => [r.key, r.announcement_image_url])
    );
  }

  function announce(raw: DatabaseSync, key: string, url: string | null) {
    raw
      .prepare("UPDATE model_releases SET announcement_url = ? WHERE key = ?")
      .run(url, key);
  }

  it("stores the og:image and does not write again when the URL is unchanged", async () => {
    const { raw, db, model } = d1();
    model("a", "OpenAI", "GPT-6.3");
    announce(raw, "a", POST);
    let reads = 0;
    const readPage = async (url: string) => {
      reads += 1;
      return { url, html: html(PICTURE) };
    };
    expect(await resolveAnnouncementImages(db, readPage)).toBe(1);
    expect(images(raw).a).toBe(PICTURE);
    expect(await resolveAnnouncementImages(db, readPage)).toBe(0);
    expect(reads).toBe(1);
    expect(images(raw).a).toBe(PICTURE);
  });

  it("leaves the image null when the announcement is missing", async () => {
    const { raw, db, model } = d1();
    model("a", "OpenAI", "GPT-6.3");
    const readPage = async () => {
      throw new Error("should not fetch");
    };
    expect(await resolveAnnouncementImages(db, readPage)).toBe(0);
    expect(images(raw).a).toBeNull();
  });

  it("leaves the image null and still succeeds when the fetch fails", async () => {
    const { raw, db, model } = d1();
    model("a", "OpenAI", "GPT-6.3");
    announce(raw, "a", POST);
    const readPage = async () => {
      throw new Error("down");
    };
    await expect(resolveAnnouncementImages(db, readPage)).resolves.toBe(0);
    expect(images(raw).a).toBeNull();
  });

  it("leaves the image null when the page has no og:image", async () => {
    const { raw, db, model } = d1();
    model("a", "OpenAI", "GPT-6.3");
    announce(raw, "a", POST);
    expect(
      await resolveAnnouncementImages(db, async (url) => ({
        url,
        html: "<html><img src='https://cdn.example/story.jpg'></html>",
      }))
    ).toBe(0);
    expect(images(raw).a).toBeNull();
  });
});
