/** The parts of `document` and `window` the poll needs, so a test can stand in. */
export interface PollHost {
  isHidden(): boolean;
  onVisibilityChange(listener: () => void): () => void;
  setInterval(run: () => void, ms: number): number;
  clearInterval(id: number): void;
}

const browserHost: PollHost = {
  isHidden: () => document.hidden,
  onVisibilityChange(listener) {
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  },
  setInterval: (run, ms) => window.setInterval(run, ms),
  clearInterval: (id) => window.clearInterval(id),
};

/**
 * Run `run` every `intervalMs` while the tab is visible, and once when it
 * becomes visible again after missing a turn. A background tab asks for
 * nothing: every request is billed, and a reader cannot see the result.
 * Returns the stop function.
 */
export function pollWhileVisible(
  run: () => void,
  intervalMs: number,
  host: PollHost = browserHost
): () => void {
  let missed = false;
  const timer = host.setInterval(() => {
    if (host.isHidden()) {
      missed = true;
      return;
    }
    run();
  }, intervalMs);
  const unlisten = host.onVisibilityChange(() => {
    if (host.isHidden() || !missed) return;
    missed = false;
    run();
  });
  return () => {
    host.clearInterval(timer);
    unlisten();
  };
}
