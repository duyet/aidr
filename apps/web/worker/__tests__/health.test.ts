import { describe, expect, it } from "vitest";
import {
  ALERT_COOLDOWN_MS,
  applyCooldown,
  evaluateHealth,
  type HealthInput,
  type PriorRun,
  parsePriorRun,
  SOURCE_FAILING_RUNS,
  STUCK_SEND_GIVE_UP_MS,
  STUCK_SEND_MS,
  sourceBlockedKey,
  sourceFailingKey,
  stuckSendKey,
  TELEGRAM_QUIET_MS,
} from "../health.js";
import { deckStepLine } from "../ingest/paper-deck.js";
import { emptySourceHealth } from "../source-health.js";

const NOW = Date.UTC(2026, 8, 29, 7, 0, 0);
const HOUR = 3600 * 1000;

function input(patch: Partial<HealthInput> = {}): HealthInput {
  return {
    nowMs: NOW,
    localHour: 14,
    steps: [
      { name: "fetch", action: "27 fetched" },
      { name: "tldr", action: "generated" },
    ],
    telegramLastPostMs: { telegram: NOW - HOUR },
    llm: { total: 10, failed: 1, rateLimited: 0, tasks: [] },
    history: [],
    ...patch,
  };
}

const keys = (p: Partial<HealthInput>) =>
  evaluateHealth(input(p)).map((i) => i.key);

const tldrFailedRun: PriorRun = {
  startedAtMs: NOW - HOUR,
  steps: [{ name: "tldr", action: "skipped", reason: "LLM failed: timeout" }],
  alerts: [],
};

describe("evaluateHealth", () => {
  it("is quiet for a healthy run", () => {
    expect(keys({})).toEqual([]);
  });

  it("alerts once per row on a send stuck in sending, never on a fresh claim", () => {
    const row = (itemId: string, ageMs: number) => ({
      channel: "telegram",
      itemId,
      claimedAtMs: NOW - ageMs,
    });
    const sendingRows = [
      row("fresh", STUCK_SEND_MS - 1),
      row("stuck-a", STUCK_SEND_MS),
      row("stuck-b", 2 * HOUR),
      row("ancient", STUCK_SEND_GIVE_UP_MS + 1),
    ];
    expect(keys({ sendingRows })).toEqual([
      stuckSendKey("telegram", "stuck-a"),
      stuckSendKey("telegram", "stuck-b"),
    ]);
  });

  it("names a source the host refuses, under its own key", () => {
    const sourceHealth = {
      "google-ai": {
        ...emptySourceHealth(),
        skipReason: "blocked" as const,
        failedRuns: 3,
      },
    };
    const issues = evaluateHealth(input({ sourceHealth }));
    expect(issues.map((i) => i.key)).toEqual([sourceBlockedKey("google-ai")]);
    expect(issues[0].title).toBe("Source blocking the Worker");
    expect(issues[0].detail).toContain("3 runs in a row");
  });

  it("flags a source whose fetch failed 3 runs in a row, and only that source", () => {
    const failing = (failedRuns: number) => ({
      ...emptySourceHealth(),
      skipReason: "fetch_failed" as const,
      failedRuns,
    });
    expect(SOURCE_FAILING_RUNS).toBe(3);
    const sourceHealth = {
      "release-ollama": failing(3),
      "release-vllm": failing(2),
      hn: emptySourceHealth(),
    };
    const issues = evaluateHealth(input({ sourceHealth }));
    expect(issues.map((i) => i.key)).toEqual([
      sourceFailingKey("release-ollama"),
    ]);
    expect(issues[0].detail).toContain("3 runs in a row");
    expect(keys({ sourceHealth: undefined })).toEqual([]);
  });

  it("flags a Telegram channel that missed its daily digest", () => {
    expect(TELEGRAM_QUIET_MS).toBeGreaterThan(24 * HOUR);
    const quiet = { telegram: NOW - TELEGRAM_QUIET_MS - 1 };
    expect(keys({ telegramLastPostMs: quiet })).toEqual([
      "telegram-quiet:telegram",
    ]);
    expect(
      keys({ telegramLastPostMs: { telegram: NOW - TELEGRAM_QUIET_MS } })
    ).toEqual([]);
  });

  it("does not flag a quiet channel overnight", () => {
    const quiet = { telegram: NOW - TELEGRAM_QUIET_MS - HOUR };
    expect(keys({ telegramLastPostMs: quiet, localHour: 3 })).toEqual([]);
  });

  it("flags only a run where more than half the LLM chain calls exhausted", () => {
    expect(
      keys({ llm: { total: 10, failed: 6, rateLimited: 0, tasks: [] } })
    ).toEqual(["llm-failure-rate"]);
    expect(
      keys({ llm: { total: 10, failed: 5, rateLimited: 0, tasks: [] } })
    ).toEqual([]);
    expect(
      keys({ llm: { total: 2, failed: 2, rateLimited: 0, tasks: [] } })
    ).toEqual([]);
  });

  it("flags TL;DR only after 3 failed runs in a row", () => {
    const failing = tldrFailedRun.steps;
    expect(keys({ steps: failing, history: [tldrFailedRun] })).toEqual([]);
    expect(
      keys({ steps: failing, history: [tldrFailedRun, tldrFailedRun] })
    ).toEqual(["tldr-failing"]);
    const ok: PriorRun = {
      ...tldrFailedRun,
      steps: [{ name: "tldr", action: "generated" }],
    };
    expect(
      keys({ steps: failing, history: [tldrFailedRun, ok, tldrFailedRun] })
    ).toEqual([]);
  });

  it("flags a step that failed while the run succeeded", () => {
    expect(
      keys({
        steps: [{ name: "score", action: "failed", reason: "timeout" }],
      })
    ).toEqual(["step-failed"]);
  });

  it("does not page a paper deck that kept one language", () => {
    const shared = {
      pool: 8,
      due: 1,
      today: 1,
      tokens: 100,
      subrequests: 1,
      finding: null,
      allowance: { papers: 1, tokens: 40_000, subrequests: 4 },
      notes: [],
      ms: 1000,
    };
    const lang = {
      calls: 1,
      model: "openai/gpt-6-luna",
      tokens: 50,
      ms: 500,
      written: 1,
      deck: null,
    };
    const partial = deckStepLine({
      ...shared,
      langs: [
        {
          ...lang,
          paperId: "p1",
          lang: "en",
          ok: true,
          reason: null,
        },
        {
          ...lang,
          paperId: "p1",
          lang: "vi",
          ok: false,
          written: 0,
          reason: "draft check",
        },
      ],
    });
    expect(
      keys({
        steps: [{ name: "paper-deck", action: "generated", reason: partial }],
      })
    ).toEqual([]);
    const none = deckStepLine({
      ...shared,
      langs: [
        {
          ...lang,
          paperId: "p1",
          lang: "en",
          ok: false,
          written: 0,
          reason: "timeout",
        },
      ],
    });
    expect(
      keys({
        steps: [{ name: "paper-deck", action: "skipped", reason: none }],
      })
    ).toEqual(["step-failed"]);
  });
});

describe("applyCooldown", () => {
  const issue = evaluateHealth(
    input({ llm: { total: 4, failed: 4, rateLimited: 0, tasks: [] } })
  );

  it("suppresses a key that fired within the cooldown", () => {
    const history: PriorRun[] = [
      { startedAtMs: NOW - HOUR, steps: [], alerts: ["llm-failure-rate"] },
    ];
    expect(applyCooldown(issue, history, NOW)).toEqual([]);
  });

  it("re-alerts once the cooldown has passed", () => {
    const history: PriorRun[] = [
      {
        startedAtMs: NOW - ALERT_COOLDOWN_MS,
        steps: [],
        alerts: ["llm-failure-rate"],
      },
    ];
    expect(applyCooldown(issue, history, NOW)).toEqual(issue);
  });
});

describe("parsePriorRun", () => {
  it("reads steps and alerts, tolerating seconds and bad stats", () => {
    expect(
      parsePriorRun({
        started_at: 1_700_000_000,
        stats: JSON.stringify({
          steps: [{ name: "tldr", action: "generated" }, { bad: 1 }],
          alerts: ["step-failed", 3],
        }),
      })
    ).toEqual({
      startedAtMs: 1_700_000_000_000,
      steps: [{ name: "tldr", action: "generated" }],
      alerts: ["step-failed"],
    });
    expect(parsePriorRun({ started_at: null, stats: "{" })).toEqual({
      startedAtMs: null,
      steps: [],
      alerts: [],
    });
  });
});
