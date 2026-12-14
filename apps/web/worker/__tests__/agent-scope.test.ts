import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  mode: "propose" as "propose" | "apply",
}));

vi.mock("../review-agent/actions.js", async (orig) => ({
  ...(await orig<typeof import("../review-agent/actions.js")>()),
  agentRunMode: vi.fn(async () => mocks.mode),
  proposeFix: vi.fn(async (_env: unknown, args: unknown) => ({ args })),
}));
vi.mock("../reader-reports.js", async (orig) => ({
  ...(await orig<typeof import("../reader-reports.js")>()),
  listReaderReports: vi.fn(async () => ({
    days: 7,
    reports: [
      {
        item_id: "a1",
        target: "feedback",
        ids: [1],
        notes: ["my email is x@y.z"],
      },
    ],
  })),
  decideReaderReports: vi.fn(async () => ({ updated: 1 })),
}));
vi.mock("../admin/handlers/sources.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/sources.js")>()),
  deleteSource: vi.fn(async () => ({ deleted: true })),
}));

const { handleMcpRequest } = await import("../admin/mcp.js");
const { proposeFix } = await import("../review-agent/actions.js");
const { decideReaderReports } = await import("../reader-reports.js");
const { deleteSource } = await import("../admin/handlers/sources.js");
const { PUBLIC_READ_TOOLS } = await import(
  "../../src/lib/public-read-tools.js"
);
const { AGENT_ADMIN_TOOLS } = await import("../review-agent/tools.js");

const TOKEN = ["admin", "scope", "test"].join("-");

async function rpc(
  method: string,
  params: unknown,
  run: string | null = "gh-42"
) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${TOKEN}`,
    "content-type": "application/json",
  };
  if (run !== null) headers["x-aidr-agent-run"] = run;
  const res = await handleMcpRequest(
    new Request("https://aidr.today/api/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    {
      DB: {
        prepare() {
          throw new Error("no D1 in this test");
        },
      },
      NEWS_ADMIN_TOKEN: TOKEN,
    } as never
  );
  return {
    status: res.status,
    body: (await res.json()) as Record<string, any>,
  };
}

const call = async (name: string, args: unknown) => {
  const { body } = await rpc("tools/call", { name, arguments: args });
  return {
    isError: body.result.isError ?? false,
    payload: JSON.parse(body.result.content[0].text),
  };
};

afterEach(() => {
  vi.clearAllMocks();
  mocks.mode = "propose";
});

describe("review agent MCP scope", () => {
  it("lists only the read tools and the agent's own tools", async () => {
    const { body } = await rpc("tools/list", {});
    expect(
      body.result.tools.map((t: { name: string }) => t.name).sort()
    ).toEqual(
      [...PUBLIC_READ_TOOLS.map((t) => t.name), ...AGENT_ADMIN_TOOLS].sort()
    );
  });

  it("refuses every other operator tool, undo included", async () => {
    expect(await call("delete_source", { id: "s1" })).toMatchObject({
      isError: true,
    });
    expect(await call("undo_fix", { id: 1 })).toMatchObject({ isError: true });
    expect(deleteSource).not.toHaveBeenCalled();
  });

  it("writes into the header's run whatever run the model names", async () => {
    const res = await call("propose_fix", {
      run_id: "other-run",
      kind: "summary_fix",
    });
    expect(res.payload.args.run_id).toBe("gh-42");
    expect(vi.mocked(proposeFix)).toHaveBeenCalledTimes(1);
  });

  it("strips reader notes from the report list", async () => {
    const res = await call("list_reader_reports", {});
    expect(res.payload.reports).toEqual([
      { item_id: "a1", target: "feedback", ids: [1] },
    ]);
  });

  it("decides reader reports only in an apply run", async () => {
    expect(
      await call("decide_reader_reports", { ids: [1], status: "acted" })
    ).toMatchObject({
      isError: true,
    });
    expect(decideReaderReports).not.toHaveBeenCalled();
    mocks.mode = "apply";
    expect(
      await call("decide_reader_reports", { ids: [1], status: "acted" })
    ).toMatchObject({
      isError: false,
      payload: { updated: 1 },
    });
  });

  it("refuses a malformed run header", async () => {
    expect((await rpc("tools/list", {}, "bad run id")).status).toBe(400);
  });

  it("keeps the full operator list without the header", async () => {
    const { body } = await rpc("tools/list", {}, null);
    const names = body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("delete_source");
    expect(names).toContain("undo_fix");
  });
});
