import { describe, expect, it, vi } from "vitest";
import { type PollHost, pollWhileVisible } from "./visible-poll";

function host() {
  let hidden = false;
  let tick = () => {};
  let changed = () => {};
  const cleared = vi.fn();
  const unlistened = vi.fn();
  const pollHost: PollHost = {
    isHidden: () => hidden,
    onVisibilityChange(listener) {
      changed = listener;
      return unlistened;
    },
    setInterval(run) {
      tick = run;
      return 1;
    },
    clearInterval: cleared,
  };
  return {
    pollHost,
    tick: () => tick(),
    show(visible: boolean) {
      hidden = !visible;
      changed();
    },
    cleared,
    unlistened,
  };
}

// The homepage refreshes its feed every two minutes. A tab left open in the
// background kept asking all day, one billed request each time.
describe("pollWhileVisible", () => {
  it("asks on each turn while the tab is visible", () => {
    const h = host();
    const run = vi.fn();
    pollWhileVisible(run, 120_000, h.pollHost);
    h.tick();
    h.tick();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("asks nothing while hidden, then once on return", () => {
    const h = host();
    const run = vi.fn();
    pollWhileVisible(run, 120_000, h.pollHost);
    h.show(false);
    h.tick();
    h.tick();
    h.tick();
    expect(run).not.toHaveBeenCalled();
    h.show(true);
    expect(run).toHaveBeenCalledOnce();
  });

  it("does not ask on return when no turn was missed", () => {
    const h = host();
    const run = vi.fn();
    pollWhileVisible(run, 120_000, h.pollHost);
    h.show(false);
    h.show(true);
    expect(run).not.toHaveBeenCalled();
  });

  it("stops the timer and the listener", () => {
    const h = host();
    const stop = pollWhileVisible(vi.fn(), 120_000, h.pollHost);
    stop();
    expect(h.cleared).toHaveBeenCalledWith(1);
    expect(h.unlistened).toHaveBeenCalledOnce();
  });
});
