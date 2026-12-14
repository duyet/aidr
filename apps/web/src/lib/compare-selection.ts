import { useCallback, useEffect, useState } from "react";
import { COMPARE_MAX } from "./model-benchmarks";

const STORAGE_KEY = "aidr:models-compare";

function read(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "[]"
    );
    return Array.isArray(parsed)
      ? parsed
          .filter((k): k is string => typeof k === "string")
          .slice(0, COMPARE_MAX)
      : [];
  } catch {
    return [];
  }
}

/** Toggling a model's key: off when it is in, on when there is room. */
export function toggleKey(cur: readonly string[], key: string): string[] {
  if (cur.includes(key)) return cur.filter((k) => k !== key);
  return cur.length < COMPARE_MAX ? [...cur, key] : [...cur];
}

/**
 * The models picked for comparison, kept in localStorage so a pick made on
 * a model's page is still there on the listing and in another tab. Empty
 * on the server and on the first client render, so hydration matches.
 */
export function useCompareSelection() {
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    setSelected(read());
    const sync = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setSelected(read());
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const save = useCallback((next: string[]) => {
    setSelected(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage can be blocked; the pick then lasts only for this page.
    }
  }, []);
  return {
    selected,
    toggle: (key: string) => save(toggleKey(selected, key)),
    clear: () => save([]),
  };
}
