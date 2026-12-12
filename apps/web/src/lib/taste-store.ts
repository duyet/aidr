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

export const TASTE_STORAGE_KEY = "news_taste";

let current: TasteProfile | null = null;
const listeners = new Set<() => void>();

function read(): TasteProfile {
  try {
    const raw = localStorage.getItem(TASTE_STORAGE_KEY);
    return raw ? parseTaste(JSON.parse(raw)) : EMPTY_TASTE;
  } catch {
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
  } catch {}
  for (const listener of listeners) listener();
}

export function resetTaste(): void {
  setTaste(EMPTY_TASTE);
}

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

export function useTaste(): TasteProfile {
  return useSyncExternalStore(subscribe, getTaste, () => EMPTY_TASTE);
}

export const TasteReasons = createContext<ReadonlyMap<string, Reason>>(
  new Map()
);
