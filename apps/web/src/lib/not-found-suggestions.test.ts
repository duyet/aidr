import { describe, expect, it } from "vitest";
import {
  apiRouteNotFoundPayload,
  KNOWN_PAGES,
  notFoundHelp,
} from "./not-found-suggestions";

describe("notFoundHelp", () => {
  it("tells an agent guessing /pricing that reading is free", () => {
    const help = notFoundHelp("/pricing", "en");
    expect(help.likely).toMatch(/free/i);
    expect(help.pages[0]?.path).toBe("/about");
  });

  it("sends a docs guess to the agent guide and the MCP page first", () => {
    const help = notFoundHelp("/docs/auth/tokens", "en");
    expect(help.pages.slice(0, 2).map((p) => p.path)).toEqual([
      "/llms.txt",
      "/mcp",
    ]);
  });

  it("ranks a near-miss spelling to the real page", () => {
    expect(notFoundHelp("/modles", "en").pages[0]?.path).toBe("/models");
    expect(notFoundHelp("/paper", "en").pages[0]?.path).toBe("/papers");
  });

  it("keeps the two languages apart", () => {
    const vi = notFoundHelp("/pricing", "vi");
    expect(vi.likely).toMatch(/miễn phí/);
    expect(vi.likely).not.toMatch(/free/i);
  });

  it("returns at most ten real pages and no guess for noise", () => {
    const help = notFoundHelp("/xyzzy", "en");
    expect(help.likely).toBeNull();
    expect(help.pages).toHaveLength(10);
    const known = new Set(KNOWN_PAGES.map((p) => p.path));
    for (const page of help.pages) expect(known.has(page.path)).toBe(true);
  });
});

describe("apiRouteNotFoundPayload", () => {
  it("names the route and the contract to read next", () => {
    const body = apiRouteNotFoundPayload("/api/stories");
    expect(body.error).toBe("route_not_found");
    expect(body.message).toContain("/api/stories");
    expect(body.next).toContain("/openapi.json");
    expect(body.see).toContain("https://aidr.today/openapi.json");
  });
});
