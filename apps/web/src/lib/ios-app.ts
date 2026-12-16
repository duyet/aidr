import { IOS_APP_STORE_ID, SITE_URL } from "./site";
import type { Lang } from "./types";

export function iosOgImagePath(lang: Lang): string {
  return `/media/ios/og-iphone-v1-${lang}.jpg`;
}

export function iosOgImageUrl(lang: Lang): string {
  return `${SITE_URL}${iosOgImagePath(lang)}`;
}

export function iosSmartBannerMeta(
  pageURL?: string
): { name: string; content: string }[] {
  const content = pageURL
    ? `app-id=${IOS_APP_STORE_ID}, app-argument=${pageURL}`
    : `app-id=${IOS_APP_STORE_ID}`;
  return [{ name: "apple-itunes-app", content }];
}
