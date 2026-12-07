import { IOS_APP_STORE_URL } from "../src/lib/site";

/** `/app` sends readers to the App Store listing, for videos, posts and print.
 *  The 302 lands in Cloudflare request logs; a Worker redirect has no page to
 *  fire a browser event from. Apple picks the reader's own storefront. */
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
