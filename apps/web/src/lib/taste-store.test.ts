/** @vitest-environment happy-dom */
import { afterEach, describe, expect, it } from "vitest";
import { EMPTY_TASTE } from "./taste";
import {
  getTaste,
  noteSignal,
  resetTaste,
  setTaste,
  TASTE_STORAGE_KEY,
} from "./taste-store";
import type { FeedItem } from "./types";

const story = {
  id: "a",
  url: "https://www.example.com/post",
  source_id: "hn",
  title: "Quiet update",
  category: "Chips",
  tags: ["nvidia"],
} as FeedItem;

const stored = () =>
  JSON.parse(localStorage.getItem(TASTE_STORAGE_KEY) ?? "null");

afterEach(() => {
  resetTaste();
  localStorage.clear();
});

describe("the taste store", () => {
  it("starts empty and writes nothing until the reader acts", () => {
    expect(getTaste()).toBe(EMPTY_TASTE);
    expect(stored()).toBeNull();
  });

  it("keeps an action in this browser under its own key", () => {
    noteSignal(story, "less");
    expect(getTaste().weights["t:chips"].v).toBe(-4);
    expect(stored().weights["g:nvidia"].v).toBe(-2);
    expect(localStorage.getItem("news_prefs")).toBeNull();
  });

  it("hides a story and brings it back", () => {
    noteSignal(story, "hide");
    expect(getTaste().hidden).toEqual(["a"]);
    noteSignal(story, "unhide");
    expect(getTaste().hidden).toEqual([]);
  });

  it("reset deletes the key", () => {
    noteSignal(story, "open");
    resetTaste();
    expect(getTaste()).toBe(EMPTY_TASTE);
    expect(localStorage.getItem(TASTE_STORAGE_KEY)).toBeNull();
  });

  it("reads a broken stored value as empty", () => {
    localStorage.setItem(TASTE_STORAGE_KEY, "{not json");
    window.dispatchEvent(
      new StorageEvent("storage", { key: TASTE_STORAGE_KEY })
    );
    setTaste(getTaste());
    expect(getTaste().weights).toEqual({});
  });
});
