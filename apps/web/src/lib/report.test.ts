import { describe, expect, it, vi } from "vitest";
import {
  parseReaderReport,
  REPORT_REASONS as WORKER_REASONS,
} from "../../worker/reader-reports";
import {
  REPORT_REASONS,
  type ReportDraft,
  type ReportTarget,
  reportBody,
  sendReport,
} from "./report";

const ID = "abcdef12deadbeef";

describe("the web report body", () => {
  it("offers only reasons the Worker accepts for the same target", () => {
    for (const target of Object.keys(REPORT_REASONS) as ReportTarget[]) {
      expect([...REPORT_REASONS[target]], target).toEqual([
        ...WORKER_REASONS[target],
      ]);
    }
  });

  it("is a v2 body the Worker parses, for every target and reason", () => {
    const base: Record<ReportTarget, Partial<ReportDraft>> = {
      summary: { itemId: ID, lang: "en", length: "medium", promptVersion: 3 },
      translation: { itemId: ID, lang: "vi", length: "short" },
      picture: { itemId: ID, lang: "en" },
      link: { itemId: ID, lang: "vi" },
      feedback: {},
    };
    for (const target of Object.keys(REPORT_REASONS) as ReportTarget[]) {
      for (const reason of REPORT_REASONS[target]) {
        const body = JSON.stringify(
          reportBody({ target, reason, ...base[target] } as ReportDraft)
        );
        const parsed = parseReaderReport(body);
        expect(parsed, `${target}/${reason}`).toMatchObject({
          target,
          reason,
          note: null,
        });
      }
    }
  });

  it("carries the length and prompt version a summary report was made on", () => {
    expect(
      parseReaderReport(
        JSON.stringify(
          reportBody({
            target: "summary",
            reason: "too_long",
            itemId: ID,
            lang: "en",
            length: "medium",
            promptVersion: 3,
          })
        )
      )
    ).toMatchObject({ length: "medium", promptVersion: 3, itemId: ID });
  });

  it("sends general feedback with no story and no free text", () => {
    const body = reportBody({ target: "feedback", reason: "idea" });
    expect(body).toEqual({ v: 2, target: "feedback", reason: "idea" });
    expect(parseReaderReport(JSON.stringify(body))).toMatchObject({
      itemId: null,
      note: null,
    });
  });
});

describe("sendReport", () => {
  const draft: ReportDraft = {
    target: "link",
    reason: "broken",
    itemId: ID,
    lang: "en",
  };
  const reply = (status: number) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status }))
    );

  it("maps the route's answers to an outcome", async () => {
    reply(204);
    expect(await sendReport(draft)).toBe("sent");
    reply(429);
    expect(await sendReport(draft)).toBe("limited");
    reply(404);
    expect(await sendReport(draft)).toBe("failed");
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    expect(await sendReport(draft)).toBe("failed");
  });

  it("posts the body to the same-origin route", async () => {
    reply(204);
    await sendReport(draft);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe("/api/report");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      v: 2,
      target: "link",
      reason: "broken",
      item_id: ID,
      lang: "en",
    });
  });
});
