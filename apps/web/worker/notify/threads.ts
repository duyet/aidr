import { dayArchiveOgPath } from "../../src/lib/day-archive.js";
import { absoluteSiteUrl, isSiteUrl } from "../../src/lib/locale-url.js";
import type { Env } from "../types.js";
import type { DailyDigest, Notifier, SendResult } from "./types.js";

const TEXT_CAP = 500;
const BULLET_CAP = 160;

const NOT_WIRED: SendResult = {
  status: "rejected",
  error: "threads poster is not wired",
};

interface ThreadsDailyPayload {
  date: string;
  text: string;
  imageUrl: string;
}

function threadsConfigured(env: Env): {
  userId: string;
  token: string;
} {
  const userId = env.THREADS_USER_ID?.trim() ?? "";
  const token = env.THREADS_ACCESS_TOKEN?.trim() ?? "";
  if (userId && !/^\d{5,32}$/.test(userId)) {
    throw new Error("THREADS_USER_ID is not a Threads user id");
  }
  if (token && !userId) {
    throw new Error(
      "THREADS_ACCESS_TOKEN is set but THREADS_USER_ID is missing"
    );
  }
  return { userId, token };
}

export function threadsEnabled(env: Env): boolean {
  const { userId, token } = threadsConfigured(env);
  return Boolean(userId && token);
}

function clipLine(value: string, cap: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= cap) return clean;
  return `${clean.slice(0, Math.max(1, cap - 1)).trimEnd()}…`;
}

export function buildThreadsDaily(digest: DailyDigest): ThreadsDailyPayload {
  const heading =
    digest.lang === "en"
      ? `AI news today — ${digest.date}`
      : `AI hôm nay — ${digest.date}`;
  const lines = [heading, ""];
  for (const bullet of digest.bullets) {
    const text = clipLine(bullet.text, BULLET_CAP);
    if (!text) continue;
    const next = [...lines, `• ${text}`];
    if (next.join("\n").length > TEXT_CAP) break;
    lines.push(`• ${text}`);
  }
  const imageUrl = absoluteSiteUrl(dayArchiveOgPath(digest.date), digest.lang);
  if (!isSiteUrl(imageUrl)) {
    throw new Error("Threads image is not on aidr.today");
  }
  return { date: digest.date, text: lines.join("\n").trim(), imageUrl };
}

export const threadsEnNotifier: Notifier = {
  id: "threads-en",
  lang: "en",
  target: (env) => threadsConfigured(env).userId,
  enabled: threadsEnabled,

  async sendDigest(): Promise<SendResult> {
    return NOT_WIRED;
  },

  async sendStory(): Promise<SendResult> {
    return NOT_WIRED;
  },
};
