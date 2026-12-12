import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildDigestMessage,
  buildStoryCaption,
} from "../../../worker/notify/telegram.js";
import type {
  DailyDigest,
  StoryPayload,
} from "../../../worker/notify/types.js";
import { TELEGRAM_DIGEST } from "./TelegramPreview";

const here = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(here, file), "utf8");
const previewSrc = read("TelegramPreview.tsx");
const channelSrc = read("TelegramChannel.tsx");

function sampleCopy() {
  const en = TELEGRAM_DIGEST.en;
  return { bullets: [...en.bullets], story: en.story };
}

describe("telegram tab preview", () => {
  it("shows a channel mock instead of copy and a button only", () => {
    expect(channelSrc).toContain("<TelegramPreview");
    expect(previewSrc).toMatch(/function TelegramPreview[\s\S]*BrowserFrame/);
    expect(channelSrc).toContain("TELEGRAM_FEATURES");
  });

  it("offers both channels", () => {
    expect(channelSrc).toContain("TELEGRAM_URL");
    expect(channelSrc).toContain("TELEGRAM_EN_URL");
    expect(channelSrc).toContain("TELEGRAM_HANDLE");
    expect(channelSrc).toContain("TELEGRAM_EN_HANDLE");
  });

  it("keeps the preview copy inside the existing en/vi pattern", () => {
    expect(previewSrc).toContain("TELEGRAM_DIGEST");
    expect(previewSrc).toMatch(
      /const copy = TELEGRAM_DIGEST\[channel === "vi"/
    );
  });

  it("renders bullets the digest message would actually contain", () => {
    const { bullets } = sampleCopy();
    expect(bullets.length).toBeGreaterThan(0);

    const message = buildDigestMessage({
      date: "2026-09-27",
      lang: "en",
      bullets: bullets.map((text) => ({ text, url: null })),
    } as unknown as DailyDigest);

    for (const bullet of bullets) {
      expect(message).toContain(bullet);
    }
  });

  it("renders a trending post the channel would actually send", () => {
    const { story } = sampleCopy();
    const caption = buildStoryCaption({
      id: "abcdef1234567890",
      title: story.title,
      summary: story.summary,
      category: "Infra",
      points: 412,
      comments: 96,
    } as unknown as StoryPayload);

    expect(caption).toContain(story.title);
    expect(caption).toContain(story.summary);
    expect(caption).toContain("#Infra");
    expect(story.meta).toContain("#Infra");
  });

  it("uses the digest's YYYY-MM-DD stamp, not a prettified date", () => {
    const { bullets } = sampleCopy();
    const message = buildDigestMessage({
      date: "2026-09-27",
      lang: "en",
      bullets: bullets.map((text) => ({ text, url: null })),
    } as unknown as DailyDigest);
    expect(message).toContain("2026-09-27");
    expect(TELEGRAM_DIGEST.en.date).toBe("2026-09-27");
  });
});
