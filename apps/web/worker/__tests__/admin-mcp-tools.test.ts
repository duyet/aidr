import { afterEach, describe, expect, it, vi } from "vitest";

const echo = vi.hoisted(
  () => (fn: string) =>
    vi.fn(async (_env: unknown, ...args: unknown[]) => ({ fn, args }))
);

vi.mock("../admin/handlers/day-video.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/day-video.js")>()),
  deleteDayVideo: echo("deleteDayVideo"),
  sendDayVideoTelegram: echo("sendDayVideoTelegram"),
  setDayVideo: echo("setDayVideo"),
}));
vi.mock("../admin/handlers/sources.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/sources.js")>()),
  deleteSource: echo("deleteSource"),
  listSources: echo("listSources"),
  upsertSource: echo("upsertSource"),
}));
vi.mock("../admin/handlers/status.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/status.js")>()),
  getDiagnostics: echo("getDiagnostics"),
  getStatus: echo("getStatus"),
}));
vi.mock("../admin/handlers/ingest.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/ingest.js")>()),
  previewRanking: echo("previewRanking"),
  triggerIngest: echo("triggerIngest"),
}));
vi.mock("../admin/handlers/tldr.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/tldr.js")>()),
  previewTldr: echo("previewTldr"),
}));
vi.mock("../reader-reports.js", async (orig) => ({
  ...(await orig<typeof import("../reader-reports.js")>()),
  listReaderReports: echo("listReaderReports"),
  decideReaderReports: echo("decideReaderReports"),
}));
vi.mock("../review-agent/actions.js", async (orig) => ({
  ...(await orig<typeof import("../review-agent/actions.js")>()),
  applyFix: echo("applyFix"),
  finishAgentRun: echo("finishAgentRun"),
  proposeFix: echo("proposeFix"),
  startAgentRun: echo("startAgentRun"),
  undoFix: echo("undoFix"),
}));
vi.mock("../admin/handlers/items.js", async (orig) => ({
  ...(await orig<typeof import("../admin/handlers/items.js")>()),
  pushItems: echo("pushItems"),
}));

const handlers = {
  ...(await import("../admin/handlers/common.js")),
  ...(await import("../admin/handlers/items.js")),
  ...(await import("../admin/handlers/sources.js")),
  ...(await import("../admin/handlers/ingest.js")),
  ...(await import("../admin/handlers/unmerge.js")),
  ...(await import("../admin/handlers/tldr.js")),
  ...(await import("../admin/handlers/status.js")),
  ...(await import("../admin/handlers/captions.js")),
  ...(await import("../admin/handlers/moderation.js")),
  ...(await import("../admin/handlers/day-video.js")),
  ...(await import("../reader-reports.js")),
  ...(await import("../review-agent/actions.js")),
};
const { ADMIN_MCP_TOOL_NAMES } = await import("../mcp/admin-tools.js");
const { handleMcpRequest } = await import("../admin/mcp.js");
const { ADMIN_ROUTES } = await import("../admin/routes.js");

const TOKEN = ["admin", "mcp", "test"].join("-");

async function callTool(name: string, args: unknown) {
  const request = new Request("https://aidr.today/api/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const env = {
    DB: {
      prepare() {
        throw new Error("no D1 in this test");
      },
    },
    NEWS_ADMIN_TOKEN: TOKEN,
  } as never;
  const res = await handleMcpRequest(request, env);
  const json = (await res.json()) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  return {
    status: res.status,
    isError: json.result.isError ?? false,
    payload: JSON.parse(json.result.content[0].text),
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

type HandlerName = keyof typeof handlers;

const ROWS: [string, unknown, HandlerName, unknown[]][] = [
  [
    "push_items",
    { items: { url: "https://e.x/a", title: "A" }, extra: 1 },
    "pushItems",
    [{ url: "https://e.x/a", title: "A" }, "mcp"],
  ],
  ["push_items", [], "pushItems", [undefined, "mcp"]],
  ["list_sources", "x", "listSources", []],
  ["list_sources", null, "listSources", []],
  [
    "upsert_source",
    { id: "s1", name: "S", type: "push", enabled: false },
    "upsertSource",
    ["s1", { id: "s1", name: "S", type: "push", enabled: false }, "mcp"],
  ],
  [
    "upsert_source",
    { name: "S" },
    "upsertSource",
    [undefined, { name: "S" }, "mcp"],
  ],
  ["delete_source", { id: "s1" }, "deleteSource", ["s1", "mcp"]],
  ["delete_source", {}, "deleteSource", [undefined, "mcp"]],
  [
    "trigger_ingest",
    { force: true, dryRun: true, steps: ["fetch"], other: 1 },
    "triggerIngest",
    [{ force: true, dryRun: true, steps: ["fetch"] }],
  ],
  [
    "trigger_ingest",
    {},
    "triggerIngest",
    [{ force: undefined, dryRun: undefined, steps: undefined }],
  ],
  ["get_status", {}, "getStatus", []],
  ["get_diagnostics", {}, "getDiagnostics", []],
  ["preview_ranking", { limit: 5 }, "previewRanking", [5]],
  ["preview_ranking", {}, "previewRanking", [undefined]],
  ["preview_tldr", {}, "previewTldr", []],
  [
    "set_day_video",
    {
      date: "2026-01-02",
      lang: "vi",
      video: "abcdefghijk",
      short: null,
      title: "T",
      other: 1,
    },
    "setDayVideo",
    [
      "2026-01-02",
      { lang: "vi", video: "abcdefghijk", short: null, title: "T" },
      "mcp",
    ],
  ],
  [
    "delete_day_video",
    { date: "2026-01-02", lang: "en" },
    "deleteDayVideo",
    ["2026-01-02", "en"],
  ],
  [
    "delete_day_video",
    { date: "2026-01-02" },
    "deleteDayVideo",
    ["2026-01-02", undefined],
  ],
  [
    "send_day_video_telegram",
    { date: "2026-01-02", lang: "en", chat_id: "@x", other: 1 },
    "sendDayVideoTelegram",
    ["2026-01-02", { lang: "en", chat_id: "@x" }],
  ],
  [
    "list_reader_reports",
    { days: 3, target: "summary", status: "new" },
    "listReaderReports",
    [{ days: 3, target: "summary", status: "new" }],
  ],
  [
    "list_reader_reports",
    {},
    "listReaderReports",
    [{ days: undefined, target: undefined, status: undefined }],
  ],
  [
    "decide_reader_reports",
    { ids: [4], status: "filed", issue: 9 },
    "decideReaderReports",
    [{ ids: [4], status: "filed", issue: 9 }],
  ],
  [
    "propose_fix",
    { run_id: "r1", kind: "summary_fix", reason: "why" },
    "proposeFix",
    [{ run_id: "r1", kind: "summary_fix", reason: "why" }],
  ],
  ["apply_fix", { id: 3 }, "applyFix", [{ id: 3 }, "mcp"]],
  ["undo_fix", { id: 3 }, "undoFix", [{ id: 3 }, "mcp"]],
  [
    "start_agent_run",
    { run_id: "r1", day: "2026-12-13", mode: "propose" },
    "startAgentRun",
    [{ run_id: "r1", day: "2026-12-13", mode: "propose" }],
  ],
  [
    "finish_agent_run",
    { run_id: "r1", status: "done" },
    "finishAgentRun",
    [{ run_id: "r1", status: "done" }],
  ],
];

describe("admin MCP tools", () => {
  it("covers every operator tool", () => {
    expect(new Set(ROWS.map(([name]) => name))).toEqual(
      new Set(ADMIN_MCP_TOOL_NAMES)
    );
  });

  it("runs each operator tool through exactly one route", () => {
    const names = ADMIN_ROUTES.flatMap((route) =>
      route.tool ? [route.tool.name] : []
    );
    expect([...names].sort()).toEqual([...ADMIN_MCP_TOOL_NAMES].sort());
  });

  it.each(ROWS)("%s %o reaches %s", async (name, args, fn, expected) => {
    const res = await callTool(name, args);
    expect(res.status).toBe(200);
    expect(res.isError).toBe(false);
    expect(res.payload.fn).toBe(fn);
    const mock = vi.mocked(handlers[fn] as (...a: unknown[]) => unknown);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0].slice(1)).toStrictEqual(expected);
  });

  it("returns a handler error as an isError result with no status", async () => {
    vi.mocked(handlers.deleteSource).mockResolvedValueOnce({
      error: "source not found",
      status: 404,
    });
    expect(await callTool("delete_source", { id: "s1" })).toEqual({
      status: 200,
      isError: true,
      payload: { error: "source not found" },
    });
  });

  it("lets a thrown ingest trigger escape the request", async () => {
    vi.mocked(handlers.triggerIngest).mockRejectedValueOnce(
      new Error("create failed")
    );
    await expect(callTool("trigger_ingest", {})).rejects.toThrow(
      "create failed"
    );
  });
});
