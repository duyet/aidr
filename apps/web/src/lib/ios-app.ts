import { IOS_APP_STORE_ID, SITE_URL } from "./site";
import type { Lang } from "./types";

/** The /ios share card, 1200 x 630, one per language, built from the real
 *  screenshots by `scripts/render-ios-og.ts`. The name is the cache key:
 *  a new render gets a new version in the name (see public/_headers). */
export function iosOgImagePath(lang: Lang): string {
  return `/media/ios/og-iphone-v1-${lang}.jpg`;
}

export function iosOgImageUrl(lang: Lang): string {
  return `${SITE_URL}${iosOgImagePath(lang)}`;
}

/** `apple-itunes-app` meta: Safari on iPhone shows its install banner, or
 *  "Open" when the app is already installed. */
export function iosSmartBannerMeta(): { name: string; content: string }[] {
  return [{ name: "apple-itunes-app", content: `app-id=${IOS_APP_STORE_ID}` }];
}
