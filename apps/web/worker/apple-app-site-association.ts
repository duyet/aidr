/**
 * Apple App Site Association for the iOS app's shared web credentials.
 * Apple fetches `/.well-known/apple-app-site-association` with no redirect and
 * wants JSON; without this route the SPA answers with HTML. The Clerk proxy
 * serves the same document at `/__clerk/.well-known/...` for the Clerk
 * Frontend API. The team id is public (it is in the app's signing identity).
 */
export const AASA_PATH = "/.well-known/apple-app-site-association";

const APPLE_TEAM_ID = "P4A6CR6C3X";
const IOS_BUNDLE_ID = "oneni.aidr.app";

export const AASA_BODY = JSON.stringify({
  webcredentials: { apps: [`${APPLE_TEAM_ID}.${IOS_BUNDLE_ID}`] },
});

export function aasaResponse(method: string): Response {
  return new Response(method === "HEAD" ? null : AASA_BODY, {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
