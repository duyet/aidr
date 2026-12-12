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
