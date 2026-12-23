/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AB_SCRIPT,
  AB_TESTS,
  abGoal,
  abSeen,
  abVariant,
  STORY_OPENED,
} from "./ab";

const draw = () => new Function(AB_SCRIPT)();
const sent = () =>
  vi.mocked(fetch).mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

function act(trusted = true) {
  const event = new Event("pointerdown");
  Object.defineProperty(event, "isTrusted", { value: trusted });
  window.dispatchEvent(event);
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.ab;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null))
  );
  Object.defineProperty(navigator, "webdriver", {
    value: false,
    configurable: true,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("website design tests", () => {
  it("draws each version once and keeps it on the next visit", () => {
    const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
    draw();
    expect(document.documentElement.dataset.ab).toBe(
      Object.keys(AB_TESTS).join(" ")
    );
    random.mockReturnValue(0.1);
    draw();
    expect(abVariant("weekly")).toBe("b");
  });

  it("counts nobody until a person acts, then counts them once", () => {
    draw();
    abSeen("topics");
    act(false);
    expect(sent()).toEqual([]);
    act();
    abSeen("topics");
    act();
    expect(sent()).toEqual([
      { test: "topics", variant: abVariant("topics"), event: "seen" },
    ]);
  });

  it("never counts an automated browser", () => {
    Object.defineProperty(navigator, "webdriver", {
      value: true,
      configurable: true,
    });
    draw();
    abSeen("topics");
    act();
    abGoal("topics");
    expect(sent()).toEqual([]);
  });

  it("counts a goal once, and only for a test the browser is in", () => {
    draw();
    abGoal("topics");
    expect(sent()).toEqual([]);
    abSeen("topics");
    act();
    abGoal("topics");
    abGoal("topics");
    expect(sent().map((b) => b.event)).toEqual(["seen", "goal"]);
  });

  it("says once that a first story was opened, for the delayed topics panel", () => {
    draw();
    const opened = vi.fn();
    window.addEventListener(STORY_OPENED, opened);
    abGoal("story");
    abGoal("story");
    window.removeEventListener(STORY_OPENED, opened);
    expect(opened).toHaveBeenCalledOnce();
  });
});
