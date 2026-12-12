/** @vitest-environment happy-dom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFS, type Prefs, PrefsContext } from "../../lib/prefs";
import { getTaste, resetTaste } from "../../lib/taste-store";
import type { FeedItem, Lang } from "../../lib/types";
import { TasteTest, tasteSummary } from "./TasteTest";
import { TASTE_TEST_HASH, TopicsPrompt } from "./TopicsPrompt";

let latest: Prefs = DEFAULT_PREFS;

function Harness({
  initial = DEFAULT_PREFS,
  children,
}: {
  initial?: Prefs;
  children: React.ReactNode;
}) {
  const [prefs, set] = useState(initial);
  latest = prefs;
  return (
    <PrefsContext.Provider
      value={{ prefs, setPrefs: (u) => set((p) => ({ ...p, ...u })) }}
    >
      {children}
    </PrefsContext.Provider>
  );
}

const story = (id: string, category: string): FeedItem =>
  ({
    id,
    url: `https://www.example.com/${id}`,
    source_id: `source-${id}`,
    source_lang: "en",
    title: `Title ${id}`,
    title_vi: `Tiêu đề ${id}`,
    summary: `Summary ${id}`,
    summary_vi: `Tóm tắt ${id}`,
    category,
    tags: [],
  }) as Partial<FeedItem> as FeedItem;

/** Dealt as c1, m1, r1, a1, p1, c2, m2, c3: largest topic first, then round again. */
const TODAY = [
  story("c1", "Chips"),
  story("c2", "Chips"),
  story("c3", "Chips"),
  story("m1", "Models"),
  story("m2", "Models"),
  story("r1", "Research"),
  story("a1", "Agents"),
  story("p1", "Regulation"),
];

function serve(items: FeedItem[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        days: [{ date: "2026-12-12", items, categoryCounts: {} }],
      }),
    }))
  );
}

function reduceMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", () => ({ matches: reduce }));
}

const done = vi.fn();
const start = (lang: Lang = "en", initial = DEFAULT_PREFS) =>
  render(
    <Harness initial={initial}>
      <TasteTest lang={lang} onDone={done} />
    </Harness>
  );
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  serve(TODAY);
  reduceMotion(true);
});

afterEach(() => {
  cleanup();
  resetTaste();
  localStorage.clear();
  vi.unstubAllGlobals();
  done.mockClear();
  window.location.hash = "";
});

describe("tasteSummary", () => {
  it.each<[string[], string[], string, string]>([
    [
      ["chips", "agents"],
      ["policy"],
      "You lean toward Chips & infra and Agents & tools. Policy & law, not so much.",
      "Bạn nghiêng về Chip và hạ tầng, Agent và công cụ. Chính sách, pháp lý thì ít thôi.",
    ],
    [
      ["models"],
      [],
      "You lean toward Models & releases.",
      "Bạn nghiêng về Model và bản phát hành.",
    ],
    [
      [],
      ["business"],
      "You'd rather skip Business.",
      "Bạn muốn bớt tin về Kinh doanh.",
    ],
    [[], [], "I couldn't read you yet.", "Mình chưa đoán được gu của bạn."],
  ])("more %j, less %j", (more, less, en, vi) => {
    const read = { more, less } as Parameters<typeof tasteSummary>[0];
    expect(tasteSummary(read, "en")).toBe(en);
    expect(tasteSummary(read, "vi")).toBe(vi);
  });
});

describe("TasteTest", () => {
  it("asks about today's stories, then follows what the reader liked", async () => {
    start("en", { ...DEFAULT_PREFS, interests: ["policy"] });
    expect(await screen.findByText("Title c1")).toBeTruthy();
    for (const name of [
      "Like",
      "Hide",
      "Skip",
      "Skip",
      "Skip",
      "Like",
      "Skip",
      "Skip",
    ]) {
      press(name);
    }
    expect(
      screen.getByText(
        "You lean toward Chips & infra. Models & releases, not so much."
      )
    ).toBeTruthy();
    expect(getTaste().interviewedDay).toBeNull();

    press("Looks right");
    expect(latest.interests).toEqual(["chips", "policy"]);
    expect(getTaste().weights["t:chips"].v).toBe(6);
    expect(getTaste().weights["t:models"].v).toBe(-4);
    expect(getTaste().hidden).toEqual([]);
    expect(getTaste().interviewedDay).not.toBeNull();
    expect(done).toHaveBeenCalledOnce();
  });

  it("lets the reader take a topic out of the read before saving", async () => {
    start();
    await screen.findByText("Title c1");
    for (const name of [
      "Like",
      "Hide",
      "Skip",
      "Skip",
      "Skip",
      "Skip",
      "Skip",
      "Skip",
    ]) {
      press(name);
    }
    press("Remove Models & releases");
    expect(screen.getByText("You lean toward Chips & infra.")).toBeTruthy();
    press("Looks right");
    expect(getTaste().weights["t:models"]).toBeUndefined();
    expect(latest.interests).toEqual(["chips"]);
  });

  it("start over deals the same deck and saves nothing", async () => {
    start();
    await screen.findByText("Title c1");
    for (let n = 0; n < TODAY.length; n++) press("Like");
    press("Start over");
    expect(screen.getByText("Title c1")).toBeTruthy();
    expect(getTaste().weights).toEqual({});
    expect(latest.interests).toEqual([]);
  });

  it("shows a Vietnamese reader Vietnamese cards only", async () => {
    start("vi");
    expect(await screen.findByText("Tiêu đề c1")).toBeTruthy();
    expect(screen.getByText("Tóm tắt c1")).toBeTruthy();
    expect(screen.queryByText("Title c1")).toBeNull();
    expect(screen.getByRole("button", { name: "Thích" })).toBeTruthy();
  });

  it("offers no test when the language cannot fill six cards", async () => {
    serve(TODAY.map((item) => ({ ...item, title_vi: null })));
    start("vi");
    expect(
      await screen.findByText(
        "Hôm nay chưa đủ tin để thử gu. Bạn chọn chủ đề nhé."
      )
    ).toBeTruthy();
  });

  it("answers with the arrow keys", async () => {
    start();
    const card = await screen.findByText("Title c1");
    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(screen.getByText("Title m1")).toBeTruthy();
    fireEvent.keyDown(screen.getByText("Title m1"), { key: "ArrowLeft" });
    expect(screen.getByText("Title r1")).toBeTruthy();
  });

  it("lets the card leave before the next one shows, with motion on", async () => {
    reduceMotion(false);
    start();
    await screen.findByText("Title c1");
    press("Like");
    expect(screen.getByText("Title c1")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Title m1")).toBeTruthy());
  });
});

describe("TopicsPrompt and the taste test", () => {
  it("offers the test on a first visit, then the picker to adjust", async () => {
    render(
      <Harness>
        <TopicsPrompt />
      </Harness>
    );
    press("Take the taste test");
    await screen.findByText("Title c1");
    for (let n = 0; n < TODAY.length; n++) press("Like");
    press("Looks right");
    expect(
      await screen.findByRole("button", { name: "Researcher" })
    ).toBeTruthy();
    expect(latest.interests).toContain("chips");
    press("Done");
    expect(screen.queryByText("What do you follow?")).toBeNull();
    expect(latest.topicsPromptDismissed).toBe(true);
  });

  it("opens again from /#taste for a reader who dismissed it", async () => {
    localStorage.setItem(
      "news_prefs",
      JSON.stringify({ topicsPromptDismissed: true, interests: ["chips"] })
    );
    window.location.hash = TASTE_TEST_HASH;
    render(
      <Harness initial={{ ...DEFAULT_PREFS, topicsPromptDismissed: true }}>
        <TopicsPrompt />
      </Harness>
    );
    expect(await screen.findByText("Title c1")).toBeTruthy();
    press("Not now");
    expect(screen.queryByText("Quick taste test")).toBeNull();
    expect(window.location.hash).toBe("");
  });
});
