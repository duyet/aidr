/**
 * The queue blocks in wrangler.toml, the binding name the producer reads and
 * the Worker's `queue` handler only work together. A missing handler shows up
 * nowhere but in production, as messages that are retried and dropped.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../worker/types";

vi.mock("@tanstack/react-start/server-entry", () => ({
  default: { fetch: vi.fn(async () => new Response("{}", { status: 200 })) },
}));
vi.mock("../worker/ingest-schedule", () => ({
  ensureIngestAlarm: vi.fn(),
  tickIngest: vi.fn(),
}));
vi.mock("../worker/ingest-scheduler", () => ({
  NewsIngestScheduler: class {},
}));
vi.mock("../worker/workflow", () => ({ NewsIngestWorkflow: class {} }));

const { default: server } = await import("./server");

const toml = readFileSync(
  fileURLToPath(new URL("../wrangler.toml", import.meta.url)),
  "utf8"
);
const block = (name: string) =>
  toml.split(`\n[[queues.${name}]]\n`)[1]?.split("\n\n")[0] ?? "";

describe("push queue wiring", () => {
  it("produces to and consumes from the same queue, under the bound name", () => {
    expect(block("producers")).toContain('binding = "PUSH_QUEUE"');
    expect(block("producers")).toContain('queue = "aidr-push"');
    expect(block("consumers")).toContain('queue = "aidr-push"');
  });

  it("keeps sending off until the owner sets PUSH_ENABLED", () => {
    expect(toml).not.toMatch(/^PUSH_ENABLED\s*=/m);
  });

  it("hands a batch to the consumer, which sends nothing while push is off", async () => {
    const message = {
      body: { kind: "trending", lang: "en", ref: "a", after: 0 },
      ack: vi.fn(),
      retry: vi.fn(),
    };
    const prepare = vi.fn();
    await server.queue(
      { messages: [message] } as unknown as Parameters<typeof server.queue>[0],
      { DB: { prepare } } as unknown as Env
    );
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });
});
