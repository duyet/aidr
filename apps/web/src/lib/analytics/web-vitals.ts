import type { Metric } from "web-vitals";
import type { EventParams } from "./events";
import { parseSlug } from "./schema";
import { track } from "./track";

type VitalsParams = EventParams<"web_vitals">;
type EdgeCache = VitalsParams["edge_cache"];

const CACHE_STATES = ["HIT", "STALE", "R2", "MISS"] as const;

export function documentCacheStatus(): EdgeCache {
  try {
    const nav = performance.getEntriesByType("navigation")[0] as
      | (PerformanceNavigationTiming & {
          serverTiming?: { name: string; description: string }[];
        })
      | undefined;
    const entry = nav?.serverTiming?.find((t) => t.name === "aidr-cache");
    const desc = entry?.description;
    return CACHE_STATES.find((state) => state === desc) ?? "none";
  } catch {
    return "none";
  }
}

export function metricParams(
  metric: Metric,
  cache: EdgeCache,
  pagePath: string
): VitalsParams {
  return {
    metric_name: metric.name,
    value: Math.round(
      metric.name === "CLS" ? metric.value * 1000 : metric.value
    ),
    metric_value: metric.value,
    metric_rating: metric.rating,
    metric_id: parseSlug(metric.id),
    navigation_type: metric.navigationType,
    edge_cache: cache,
    page_path: pagePath,
  };
}

const observedPath = new Map<Metric["name"], string>();

function observe(metric: Metric): void {
  observedPath.set(metric.name, location.pathname);
}

function report(metric: Metric): void {
  track(
    "web_vitals",
    metricParams(
      metric,
      documentCacheStatus(),
      observedPath.get(metric.name) ?? location.pathname
    )
  );
}

export async function reportWebVitals(): Promise<void> {
  try {
    const { onCLS, onFCP, onINP, onLCP, onTTFB } = await import("web-vitals");
    for (const on of [onLCP, onCLS, onINP, onFCP, onTTFB]) {
      on(observe, { reportAllChanges: true });
      on(report);
    }
  } catch {}
}
