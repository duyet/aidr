import { createContext, useSyncExternalStore } from "react";
import {
  applySignal,
  EMPTY_TASTE,
  parseTaste,
  type Reason,
  type TasteProfile,
  type TasteSignal,
  tasteDay,
} from "./taste";
import type { FeedItem } from "./types";

/** Its own key, so a reset is one delete and nothing else carries it. */
export const TASTE_STORAGE_KEY = "news_taste";

let current: TasteProfile | null = null;
const listeners = new Set<() => void>();

function read(): TasteProfile {
  try {
    const raw = localStorage.getItem(TASTE_STORAGE_KEY);
    return raw ? parseTaste(JSON.parse(raw)) : EMPTY_TASTE;
  } catch {
    // Storage blocked or the value is not JSON: nothing learned yet.
    return EMPTY_TASTE;
  }
}

export function getTaste(): TasteProfile {
  if (typeof window === "undefined") return EMPTY_TASTE;
  current ??= read();
  return current;
}

export function setTaste(next: TasteProfile): void {
  current = next;
  try {
    if (next === EMPTY_TASTE) localStorage.removeItem(TASTE_STORAGE_KEY);
    else localStorage.setItem(TASTE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: the profile lasts for this page only.
  }
  for (const listener of listeners) listener();
}

/** Forgets everything learned and every hidden story. Topics are prefs. */
export function resetTaste(): void {
  setTaste(EMPTY_TASTE);
}

/** One reader action on one story. Nothing is sent. */
export function noteSignal(
  item: Pick<
    FeedItem,
    "id" | "title" | "category" | "tags" | "url" | "source_id"
  >,
  signal: TasteSignal
): void {
  setTaste(applySignal(getTaste(), item, signal, tasteDay(Date.now())));
}

function subscribe(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== TASTE_STORAGE_KEY) return;
    current = read();
    listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The profile, empty on the server and until the page hydrates. */
export function useTaste(): TasteProfile {
  return useSyncExternalStore(subscribe, getTaste, () => EMPTY_TASTE);
}

/** Why each story of the list on screen is where it is. Empty outside one. */
export const TasteReasons = createContext<ReadonlyMap<string, Reason>>(
  new Map()
);
