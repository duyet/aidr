/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onHumanAction } from "./human";

const stops: (() => void)[] = [];
const arm = () => {
  const cb = vi.fn();
  stops.push(onHumanAction(cb));
  return cb;
};
const fire = (type: string, isTrusted: boolean) => {
  const event = new Event(type);
  Object.defineProperty(event, "isTrusted", { value: isTrusted });
  window.dispatchEvent(event);
};

// happy-dom reports itself as automated, so each test starts as a real browser.
beforeEach(() => {
  vi.stubGlobal("navigator", { webdriver: false });
});

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

describe("onHumanAction", () => {
  it("runs once, at the first real action", () => {
    const cb = arm();
    fire("pointerdown", true);
    fire("keydown", true);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("ignores scripted events and the browser's own scroll", () => {
    const cb = arm();
    fire("pointerdown", false);
    fire("scroll", true);
    expect(cb).not.toHaveBeenCalled();
  });

  it("never runs in an automated browser", () => {
    vi.stubGlobal("navigator", { webdriver: true });
    const cb = arm();
    fire("pointerdown", true);
    expect(cb).not.toHaveBeenCalled();
  });
});
