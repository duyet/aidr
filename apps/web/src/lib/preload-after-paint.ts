import { useEffect } from "react";
import { afterLcpPaint } from "./analytics/after-lcp-paint";

const scheduled = new Set<() => Promise<unknown>>();

/**
 * Loads a chunk that only an interaction needs (a dialog, a panel) once the
 * page has painted, so it stays off the first load and a first open still
 * finds it in memory. Each loader is scheduled once per page.
 */
export function usePreloadAfterPaint(load: () => Promise<unknown>): void {
  useEffect(() => {
    if (scheduled.has(load)) return;
    scheduled.add(load);
    afterLcpPaint(() => {
      void load();
    });
  }, [load]);
}
