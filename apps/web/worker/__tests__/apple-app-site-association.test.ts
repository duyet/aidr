import { describe, expect, it } from "vitest";
import {
  AASA_BODY,
  AASA_PATH,
  aasaResponse,
} from "../apple-app-site-association";

const APP_ID = "P4A6CR6C3X.oneni.aidr.app";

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

type AasaFile = {
  webcredentials: { apps: string[] };
  applinks: {
    apps: string[];
    details: { appIDs: string[]; components: Component[] }[];
  };
};

function component(path: string, exclude = false): Component {
  return exclude ? { "/": path, exclude: true } : { "/": path };
}

/** Apple's `*` matches any characters. The first matching component wins. */
function firstComponent(
  components: Component[],
  path: string
): Component | undefined {
  return components.find((entry) => pathMatches(entry["/"], path));
}

function pathMatches(pattern: string, path: string): boolean {
  let expression = "^";
  for (const character of pattern) {
    if (character === "*") expression += ".*";
    else if (character === "?") expression += ".";
    else if (/[.+^${}()|[\]\\]/.test(character)) expression += `\\${character}`;
    else expression += character;
  }
  return new RegExp(`${expression}$`).test(path);
}

describe("apple-app-site-association", () => {
  it("serves webcredentials and the universal link paths", async () => {
    const res = aasaResponse("GET");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");
    expect(res.headers.get("Cache-Control")).toContain("max-age");
    const body = (await res.json()) as AasaFile;
    expect(body).toEqual({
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
    expect(AASA_PATH).toBe("/.well-known/apple-app-site-association");

    const components = body.applinks.details[0]?.components ?? [];
    const story = firstComponent(components, "/a1b2c3d4");
    expect(story).toBeDefined();
    expect(story?.exclude).not.toBe(true);
    expect(firstComponent(components, "/llms.txt")?.exclude).toBe(true);
    expect(firstComponent(components, "/about.md")?.exclude).toBe(true);
    expect(firstComponent(components, "/media/ios/og.jpg")?.exclude).toBe(true);
    expect(JSON.parse(AASA_BODY)).toEqual(body);
  });

  it("sends no body on HEAD", async () => {
    const res = aasaResponse("HEAD");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(AASA_BODY.length).toBeGreaterThan(0);
  });
});
