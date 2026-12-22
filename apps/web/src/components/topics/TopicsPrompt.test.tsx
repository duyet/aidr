/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_PREFS, type Prefs, PrefsContext } from "../../lib/prefs";
import { TopicsEmpty } from "./TopicsEmpty";
import { TopicsPrompt } from "./TopicsPrompt";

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

const show = () =>
  render(
    <Harness>
      <TopicsPrompt />
    </Harness>
  );
const title = () => screen.queryByText("What do you follow?");

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("TopicsPrompt", () => {
  it("is not in server HTML", () => {
    expect(
      renderToString(
        <Harness>
          <TopicsPrompt />
        </Harness>
      )
    ).toBe("");
  });

  it("shows on a first visit and stays dismissed", () => {
    show();
    expect(title()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Not now/ }));
    expect(title()).toBeNull();
    expect(latest.topicsPromptDismissed).toBe(true);
  });

  it("sits above the phone tab bar", () => {
    show();
    const box = title()?.closest("section");
    expect(box?.className).toContain(
      "max-[699px]:bottom-[calc(64px+env(safe-area-inset-bottom))]"
    );
  });

  it.each([{ topicsPromptDismissed: true }, { interests: ["chips"] }])(
    "stays away from a reader with %o stored",
    (stored) => {
      localStorage.setItem("news_prefs", JSON.stringify(stored));
      show();
      expect(title()).toBeNull();
    }
  );

  it("applies a role preset and stays open to edit it", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /Pick topics/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Researcher" }));
    expect(latest.interests).toEqual(["papers", "models"]);
    fireEvent.click(screen.getByRole("button", { name: "Business" }));
    expect(latest.interests).toEqual(["papers", "models", "business"]);
    expect(title()).not.toBeNull();
  });
});

describe("TopicsEmpty", () => {
  it("turns the filter off", () => {
    render(
      <Harness initial={{ ...DEFAULT_PREFS, onlyMyTopics: true }}>
        <TopicsEmpty />
      </Harness>
    );
    fireEvent.click(screen.getByRole("button", { name: /Show all stories/ }));
    expect(latest.onlyMyTopics).toBe(false);
  });
});
