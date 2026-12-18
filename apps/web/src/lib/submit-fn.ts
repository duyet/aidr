import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireClerkUser } from "./clerk-auth-fn";
import { resolveContributionOrigin } from "../../worker/contribution-origin.js";

export type SubmitVia = "web" | "agent";

export interface SubmissionInput {
  url: string;
  title: string;
  note: string;
  user_id?: string;
  user_name?: string;
  via?: SubmitVia;
}

const TITLE_MIN = 5;
const TITLE_MAX = 300;

export function validateSubmission(input: {
  url: string;
  title: string;
  user_id?: string;
  via?: SubmitVia;
}): {
  url: string;
  title: string;
  via: SubmitVia;
} {
  const title = input.title.trim();
  if (
    title.length > 0 &&
    (title.length < TITLE_MIN || title.length > TITLE_MAX)
  ) {
    throw new Error(`Title must be ${TITLE_MIN}-${TITLE_MAX} characters`);
  }
  let url: URL;
  try {
    url = new URL(input.url.trim());
  } catch {
    throw new Error("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("URL must be http(s)");
  }
  if (!input.user_id) throw new Error("Sign in required");
  const via = input.via === "agent" ? "agent" : "web";
  return { url: url.toString(), title, via };
}

export const submitStory = createServerFn({ method: "POST" })
  .validator((input: SubmissionInput) => input)
  .handler(async ({ data }) => {
    const { userId, userName } = await requireClerkUser();
    const { env } = await import("cloudflare:workers");
    const db = (env as { DB?: D1Database }).DB;
    if (!db) throw new Error("D1 binding DB not configured");

    const { submitStory: submitStoryToDb } = await import(
      "../../worker/submissions.js"
    );
    const ip = getRequest().cf
      ? (getRequest().headers.get("CF-Connecting-IP") ?? null)
      : null;
    const source = resolveContributionOrigin({
      channel: "http",
      claimed: data.via === "agent" ? "agent" : "web",
    });
    const result = await submitStoryToDb(db, {
      url: data.url,
      title: data.title,
      note: data.note,
      userId,
      userName,
      ip: ip ?? undefined,
      origin: source.origin,
      originDetail: source.detail,
    });
    if (!result.ok) throw new Error(result.error);
    return { id: result.id };
  });
