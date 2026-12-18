import { describe, expect, it } from "vitest";
import { emptyRollup } from "../../worker/analytics-archive";
import { usageHistoryFromRollup } from "./usage-history";

describe("usageHistoryFromRollup", () => {
  it("keeps the newer row and adds a different account", () => {
    const rollup = emptyRollup();
    rollup.usageDaily.push(
      {
        day: "2026-11-12",
        client: "browser",
        hits: 9000,
        account: "old",
        asOf: "2026-12-18T01:00:00Z",
      },
      {
        day: "2026-11-12",
        client: "browser",
        hits: 2109,
        account: "old",
        asOf: "2026-12-18T09:20:00Z",
      },
      {
        day: "2026-11-12",
        client: "bot",
        hits: 3212,
        account: "old",
        asOf: "2026-12-18T09:20:00Z",
      },
      {
        day: "2026-12-17",
        client: "ios-app",
        hits: 40,
        account: "new",
        asOf: "2026-12-18T09:20:00Z",
      },
      {
        day: "2026-12-17",
        client: "canary",
        hits: 1,
        account: "new",
        asOf: "2026-12-18T08:00:00Z",
      }
    );
    rollup.usageActive.push(
      {
        day: "2026-11-12",
        dau: 12,
        mau: 4,
        installs: 2,
        account: "old",
        asOf: "2026-12-18T09:20:00Z",
      },
      {
        day: "2026-12-17",
        dau: 3,
        mau: 3,
        installs: 1,
        account: "new",
        asOf: "2026-12-18T09:20:00Z",
      }
    );

    const history = usageHistoryFromRollup(rollup);

    expect(history.status).toBe("ok");
    expect(history.requestsPerDay).toEqual([
      { date: "2026-11-12", count: 5321 },
      { date: "2026-12-17", count: 40 },
    ]);
    expect(history.byClient).toEqual([
      { name: "Bot", count: 3212, recent: 0 },
      { name: "Browser", count: 2109, recent: 0 },
      { name: "iPhone app", count: 40, recent: 40 },
    ]);
    expect(history.humans).toEqual({
      devices: 3,
      day: "2026-12-17",
      opened: 3,
      month: "2026-12",
      openedMonth: 3,
    });
    expect(history.readersPerDay).toEqual([
      { date: "2026-11-12", count: 12 },
      { date: "2026-12-17", count: 3 },
    ]);
    expect(history.installsPerDay).toEqual([
      { date: "2026-11-12", count: 2 },
      { date: "2026-12-17", count: 1 },
    ]);
    expect(history.from).toBe("2026-11-12");
    expect(history.to).toBe("2026-12-17");
  });
});
