import { IOS_APP_STORE_ID } from "./site";

/** `apple-itunes-app` meta: Safari on iPhone shows its install banner, or
 *  "Open" when the app is already installed. */
export function iosSmartBannerMeta(): { name: string; content: string }[] {
  return [{ name: "apple-itunes-app", content: `app-id=${IOS_APP_STORE_ID}` }];
}
