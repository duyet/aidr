import type { Channel } from "../src/lib/analytics/events.js";
import { isSiteUrl } from "../src/lib/locale-url.js";

export type UtmSource = Exclude<Channel, "other">;

export interface UtmTag {
  source: UtmSource;
  medium: string;
  campaign: string;
  content?: string;
}

interface UtmOptions {
  external?: boolean;
  trustedOrigin?: boolean;
}

export const STORY_CAMPAIGN = "story";

export function postContent<S extends string>(
  slot: S,
  storyId: string
): `${S}-${string}` {
  return `${slot}-${storyId.slice(0, 8)}`;
}

export function digestCampaign(date: string): string {
  return `digest-${date}`;
}

const TOKEN_PARAMS = ["token", "t", "unsubscribe", "settings", "confirm"];
const TOKEN_PATHS = ["/api/", "/feedback"];

export function carriesToken(u: URL): boolean {
  if (TOKEN_PATHS.some((p) => u.pathname.startsWith(p))) return true;
  return TOKEN_PARAMS.some((k) => u.searchParams.has(k));
}

export function withUtm(
  url: string,
  tag: UtmTag,
  opts: UtmOptions = {}
): string {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return url;
    if (!opts.external && !opts.trustedOrigin && !isSiteUrl(url)) return url;
    if ([...u.searchParams.keys()].some((k) => k.startsWith("utm_"))) {
      return url;
    }
    if (carriesToken(u)) return url;
    u.searchParams.set("utm_source", tag.source);
    u.searchParams.set("utm_medium", tag.medium);
    u.searchParams.set("utm_campaign", tag.campaign);
    if (tag.content) u.searchParams.set("utm_content", tag.content);
    return u.toString();
  } catch {
    return url;
  }
}
