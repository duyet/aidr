import { describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";

const render = vi.fn(async () => new Response("rendered"));
vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: render },
}));
vi.mock("../worker/ingest-schedule", () => ({
  ensureIngestAlarm: vi.fn(),
  tickIngest: vi.fn(),
}));
vi.mock("../worker/ingest-scheduler", () => ({
  NewsIngestScheduler: class {},
}));
vi.mock("../worker/workflow", () => ({
  NewsIngestWorkflow: class {},
}));

const { default: server } = await import("./server");

const send = (url: string, method = "GET") =>
  server.fetch(
    new Request(url, { method, headers: { Accept: "text/html" } }),
    {} as Env
  );

describe("other addresses of the site", () => {
  it.each([
    [
      "https://aidr.today:8443/ec592538?lang=vi",
      "https://aidr.today/ec592538?lang=vi",
    ],
    ["https://aidr.today:2053/", "https://aidr.today/"],
    ["http://aidr.today:8080/sign-in", "https://aidr.today/sign-in"],
    [
      "https://www.aidr.today/date/2026-12-31?lang=en&utm_source=x",
      "https://aidr.today/date/2026-12-31?lang=en&utm_source=x",
    ],
    ["http://www.aidr.today/", "https://aidr.today/"],
  ])("moves %s to the canonical origin before any render", async (from, to) => {
    for (const method of ["GET", "HEAD"]) {
      const res = await send(from, method);
      expect(res.status).toBe(301);
      expect(res.headers.get("Location")).toBe(to);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(render).not.toHaveBeenCalled();
  });

  it.each([
    "https://aidr.today/c",
    "http://localhost:3014/c",
    "https://abc123-aidr.example.workers.dev/c",
    "https://www.aidr.today.example.com/c",
  ])("leaves %s alone", async (url) => {
    const res = await send(url);
    expect(res.status).not.toBe(301);
  });

  it("leaves a write on an alternate port to its handler", async () => {
    const res = await send("https://aidr.today:8443/api/read", "POST");
    expect(res.status).not.toBe(301);
  });
});
