/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PREFS, PrefsContext } from "../../lib/prefs";
import type { Reason } from "../../lib/taste";
import {
  getTaste,
  noteSignal,
  resetTaste,
  TasteReasons,
} from "../../lib/taste-store";
import type { FeedItem } from "../../lib/types";
import { reasonText, TasteBar } from "./TasteBar";
import { TasteControls } from "./TasteControls";

const story = {
  id: "a",
  url: "https://www.example.com/post",
  source_id: "hn",
  title: "Quiet update",
  category: "Chips",
  tags: ["nvidia"],
} as FeedItem;

function bar(reason?: Reason, interests = DEFAULT_PREFS.interests) {
  return (
    <PrefsContext.Provider
      value={{ prefs: { ...DEFAULT_PREFS, interests }, setPrefs: () => {} }}
    >
      <TasteReasons.Provider
        value={new Map(reason ? [[story.id, reason]] : [])}
      >
        <TasteBar item={story} lang="en" />
      </TasteReasons.Provider>
    </PrefsContext.Provider>
  );
}

afterEach(() => {
  cleanup();
  resetTaste();
  localStorage.clear();
});

describe("reasonText", () => {
  it.each<[Reason, string, string]>([
    [
      { kind: "top" },
      "A top story today. Everyone sees it here.",
      "Tin đầu hôm nay. Ai cũng thấy ở vị trí này.",
    ],
    [
      { kind: "picked", topic: "chips" },
      "You follow Chips & infra.",
      "Bạn theo dõi Chip và hạ tầng.",
    ],
    [
      { kind: "learned", key: "g:nvidia", tier: "more" },
      "You've opened stories on nvidia.",
      "Bạn hay mở tin về nvidia.",
    ],
    [
      { kind: "learned", key: "t:policy", tier: "less" },
      "Lower down because you asked for less on Policy & law.",
      "Xếp thấp hơn vì bạn muốn bớt tin về Chính sách, pháp lý.",
    ],
    [
      { kind: "explore" },
      "From outside your topics, so you don't miss the rest.",
      "Ngoài chủ đề của bạn, để bạn không bỏ lỡ phần còn lại.",
    ],
  ])("says %j in each language, written apart", (reason, en, vi) => {
    expect(reasonText(reason, "en")).toBe(en);
    expect(reasonText(reason, "vi")).toBe(vi);
  });
});

describe("TasteBar", () => {
  it("says why the list put the story here", () => {
    render(bar({ kind: "explore" }));
    expect(
      screen.getByText("From outside your topics, so you don't miss the rest.")
    ).toBeTruthy();
  });

  it("outside a list, names a followed topic and stays quiet otherwise", () => {
    render(bar(undefined, ["chips"]));
    expect(screen.getByText("You follow Chips & infra.")).toBeTruthy();
    cleanup();
    render(bar());
    expect(screen.queryByText("In today's order.")).toBeNull();
  });

  it("show less teaches the topic and says so", () => {
    render(bar());
    fireEvent.click(screen.getByText("Show less like this"));
    expect(getTaste().weights["t:chips"].v).toBe(-4);
    expect(getTaste().hidden).toEqual([]);
    expect(
      screen.getByText("Got it. You'll see fewer stories like this.")
    ).toBeTruthy();
  });

  it("hide can be undone", () => {
    render(bar());
    fireEvent.click(screen.getByText("Hide"));
    expect(getTaste().hidden).toEqual(["a"]);
    fireEvent.click(screen.getByText("Undo"));
    expect(getTaste().hidden).toEqual([]);
  });

  it("renders on the server as if nothing was learned", () => {
    noteSignal(story, "less");
    expect(renderToString(bar())).not.toContain("Lower down");
  });
});

describe("TasteControls", () => {
  it("has nothing to reset before the reader acts", () => {
    render(<TasteControls />);
    const reset = screen
      .getByText("Reset what AI;DR learned")
      .closest("button");
    expect(reset?.disabled).toBe(true);
    expect(screen.queryByText(/Unhide/)).toBeNull();
  });

  it("unhides stories and keeps what was learned", () => {
    noteSignal(story, "hide");
    render(<TasteControls />);
    fireEvent.click(screen.getByText("Unhide 1 story"));
    expect(getTaste().hidden).toEqual([]);
    expect(getTaste().weights["t:chips"].v).toBe(-2);
  });

  it("reset forgets everything", () => {
    noteSignal(story, "less");
    render(<TasteControls />);
    fireEvent.click(screen.getByText("Reset what AI;DR learned"));
    expect(getTaste().weights).toEqual({});
  });
});
