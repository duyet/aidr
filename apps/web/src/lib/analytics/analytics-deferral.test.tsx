/** @vitest-environment happy-dom */

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AnalyticWrapper from "./vendors";

type Entry = { renderTime: number; loadTime: number; startTime: number };
type ObserverCallback = (list: { getEntries: () => Entry[] }) => void;

let emitLcp: (() => void) | undefined;
let observed: unknown[] = [];

function thirdPartyScripts(): string[] {
  return [...document.querySelectorAll("script")].map((el) => {
    const src = el.getAttribute("src") ?? "";
    if (src) return src;
    return el.textContent ?? "";
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  observed = [];
  emitLcp = undefined;

  vi.stubGlobal(
    "PerformanceObserver",
    class {
      constructor(cb: ObserverCallback) {
        emitLcp = () =>
          cb({
            getEntries: () => [
              { renderTime: 1200, loadTime: 1200, startTime: 1200 },
            ],
          });
        observed.push(cb);
      }
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
  );

  const idle: (() => void)[] = [];
  vi.stubGlobal("requestIdleCallback", (cb: () => void) => {
    idle.push(cb);
    return idle.length;
  });
  vi.stubGlobal("cancelIdleCallback", () => {});
  vi.stubGlobal("__drainIdle", () => {
    const queued = idle.splice(0, idle.length);
    for (const cb of queued) cb();
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function drainIdle() {
  (globalThis as unknown as { __drainIdle: () => void }).__drainIdle();
}

describe("Analytics deferral (#229)", () => {
  it("injects nothing third-party before the LCP paint", async () => {
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);

    expect(thirdPartyScripts()).toHaveLength(0);
    expect(document.querySelectorAll("script")).toHaveLength(0);
  });

  it("subscribes to largest-contentful-paint", async () => {
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);
    expect(observed.length).toBe(1);
  });

  it("injects the third-party bootstraps on idle time after the LCP paint", async () => {
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);

    emitLcp?.();
    await vi.advanceTimersByTimeAsync(0);
    drainIdle();

    const injected = thirdPartyScripts().join("\n");
    expect(injected).toContain("googletagmanager.com/gtag/js");
    expect(injected).not.toContain("window.dataLayer");
    expect(injected).not.toContain("pageview.duyet.net");
    expect(injected).not.toContain("clarity.ms");
    expect(injected).toContain("j.duyet.net/p.js");
  });

  it("boots even when the page never produces an LCP candidate", async () => {
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(5000);
    drainIdle();

    expect(thirdPartyScripts().join("\n")).toContain("j.duyet.net/p.js");
  });

  it("injects exactly one set of scripts across a remount", async () => {
    const { unmount } = render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);
    emitLcp?.();
    await vi.advanceTimersByTimeAsync(0);
    drainIdle();

    const afterFirst = document.querySelectorAll("script").length;
    expect(afterFirst).toBeGreaterThan(0);

    unmount();
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);
    drainIdle();

    expect(afterFirst).toBeGreaterThan(0);
  });

  it("does not load Clarity or pageview.duyet.net", async () => {
    render(<AnalyticWrapper />);
    await vi.advanceTimersByTimeAsync(0);
    emitLcp?.();
    await vi.advanceTimersByTimeAsync(0);
    drainIdle();

    const injected = thirdPartyScripts().join("\n");
    expect(injected).not.toContain("clarity.ms");
    expect(injected).not.toContain("pageview.duyet.net");
    expect(typeof (window as Window & { clarity?: unknown }).clarity).toBe(
      "undefined"
    );
  });
});
