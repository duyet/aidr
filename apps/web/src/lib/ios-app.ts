import { IOS_APP_STORE_ID, IOS_APP_STORE_LIVE } from "./site";
import type { Lang } from "./types";

/** The install link text: upcoming builds on TestFlight until the App Store listing is live. */
export function iosInstallLabel(lang: Lang): string {
  if (IOS_APP_STORE_LIVE) {
    return lang === "vi" ? "Tải trên App Store" : "Get it on the App Store";
  }
  return lang === "vi"
    ? "Thử các bản sắp ra trên TestFlight"
    : "Try upcoming builds on TestFlight";
}

/** `apple-itunes-app` smart banner meta, only once the listing is live. */
export function iosSmartBannerMeta(): { name: string; content: string }[] {
  return IOS_APP_STORE_LIVE
    ? [{ name: "apple-itunes-app", content: `app-id=${IOS_APP_STORE_ID}` }]
    : [];
}
