import { IOS_APP_STORE_URL } from "../src/lib/site";

export function appShortLinkResponse(): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: IOS_APP_STORE_URL,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
