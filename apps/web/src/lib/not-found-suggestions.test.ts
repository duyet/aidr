import { describe, expect, it } from "vitest";
import { apiRouteNotFoundPayload, notFoundHelp } from "./not-found-suggestions";

describe("notFoundHelp", () => {
  it("tells an agent guessing /pricing that reading is free", () => {
    const help = notFoundHelp("/pricing", "en");
    expect(help.likely).toMatch(/free/i);
    expect(help.meant).toBeNull();
    expect(help.pages.slice(0, 3).map((p) => p.path)).toEqual([
      "/about",
      "/subscribe",
      "/llms.txt",
    ]);
  });

  it("sends a docs guess to the agent guide and the MCP page first", () => {
    const help = notFoundHelp("/docs/auth/tokens", "en");
    expect(help.pages.slice(0, 2).map((p) => p.path)).toEqual([
      "/llms.txt",
      "/mcp",
    ]);
  });

  it("names the page a typo meant", () => {
    const modles = notFoundHelp("/modles", "en");
    expect(modles.meant?.path).toBe("/models");
    expect(modles.pages[0]?.path).toBe("/models");
    expect(notFoundHelp("/paper", "en").meant?.path).toBe("/papers");
  });

  it("keeps the two languages apart", () => {
    const vi = notFoundHelp("/pricing", "vi");
    expect(vi.likely).toMatch(/miễn phí/);
    expect(vi.likely).not.toMatch(/free/i);
  });

  it("gives noise a short fixed list, never the home page the 404 already links", () => {
    const help = notFoundHelp("/xyzzy", "en");
    expect(help.likely).toBeNull();
    expect(help.meant).toBeNull();
    expect(help.pages.map((p) => p.path)).toEqual([
      "/about",
      "/subscribe",
      "/llms.txt",
    ]);
    for (const path of ["/pricing", "/modles", "/docs"]) {
      const pages = notFoundHelp(path, "en").pages;
      expect(pages.length).toBeLessThanOrEqual(6);
      expect(pages.some((p) => p.path === "/")).toBe(false);
    }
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
