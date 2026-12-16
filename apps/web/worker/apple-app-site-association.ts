export const AASA_PATH = "/.well-known/apple-app-site-association";

const APPLE_TEAM_ID = "P4A6CR6C3X";
const IOS_BUNDLE_ID = "oneni.aidr.app";
const APP_ID = `${APPLE_TEAM_ID}.${IOS_BUNDLE_ID}`;

// Apple keeps the first matching component, so browser-only paths come first.
const EXCLUDED_PATHS = [
  "/api",
  "/api/*",
  "/.well-known",
  "/.well-known/*",
  "/account",
  "/account/*",
  "/sign-in",
  "/sign-in/*",
  "/sign-up",
  "/sign-up/*",
  "/__clerk",
  "/__clerk/*",
  "/_serverFn",
  "/_serverFn/*",
  "/about",
  "/privacy",
  "/terms",
  "/subscribe",
  "/subscribe/*",
  "/data",
  "/data/*",
  "/ios",
  "/changelog",
  "/changelog/*",
  "/release",
  "/release/*",
  "/brand",
  "/support",
  "/mcp",
  "/contribute",
  "/contribute/*",
  "/mail",
  "/extension",
  "/chrome",
  "/submit",
  "/calendar",
  "/weeks",
  "/feedback",
  "/media",
  "/media/*",
  "/sitemaps",
  "/sitemaps/*",
  "/*.md",
  "/*.txt",
  "/*.xml",
  "/*.json",
  "/*.png",
  "/*.svg",
  "/*.jpg",
  "/*.ico",
  "/*.zip",
];

const APP_PATHS = [
  "/",
  "/date/*",
  "/week/*",
  "/papers",
  "/papers/*",
  "/models",
  "/models/*",
  "/*",
];

type Component = { "/": string; exclude?: boolean };

function component(path: string, exclude = false): Component {
  return exclude ? { "/": path, exclude: true } : { "/": path };
}

export const AASA_BODY = JSON.stringify({
  webcredentials: { apps: [APP_ID] },
  applinks: {
    apps: [],
    details: [
      {
        appIDs: [APP_ID],
        components: [
          ...EXCLUDED_PATHS.map((path) => component(path, true)),
          ...APP_PATHS.map((path) => component(path)),
        ],
      },
    ],
  },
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
