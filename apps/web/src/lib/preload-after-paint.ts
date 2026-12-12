import { useEffect } from "react";
import { afterLcpPaint } from "./analytics/after-lcp-paint";

const scheduled = new Set<() => Promise<unknown>>();

export function usePreloadAfterPaint(load: () => Promise<unknown>): void {
  useEffect(() => {
    if (scheduled.has(load)) return;
    scheduled.add(load);
    afterLcpPaint(() => {
      void load();
    });
  }, [load]);
}
