/** @vitest-environment happy-dom */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { track } from "../../lib/analytics/track";
import { LangContext } from "../../lib/lang-context";
import type { Lang } from "../../lib/types";
import { TimelineMenu } from "./TimelineMenu";

const route = vi.hoisted(() => ({ path: "/" }));
vi.mock("../../lib/analytics/track", () => ({ track: vi.fn() }));
vi.mock("@tanstack/react-router", async () => {
  const React = await import("react");
  return {
    Link: ({
      children,
      to,
      search,
      params: _params,
      ...props
    }: {
      children?: React.ReactNode;
      to?: string;
      search?: Record<string, string>;
      [key: string]: unknown;
    }) => {
      const url = new URL((to ?? "#").replace(/\/\$$/, ""), "http://localhost");
      for (const [key, value] of Object.entries(search ?? {})) {
        url.searchParams.set(key, value);
      }
      return React.createElement(
        "a",
        { ...props, href: `${url.pathname}${url.search}${url.hash}` },
        children
      );
    },
    useRouterState: ({
      select,
    }: {
      select: (state: {
        location: { pathname: string; href: string };
      }) => unknown;
    }) =>
      select({
        location: { pathname: route.path, href: `${route.path}?lang=en` },
      }),
  };
});

const stopNavigation = (event: Event) => {
  if ((event.target as Element).closest("a")) event.preventDefault();
};
beforeEach(() => document.addEventListener("click", stopNavigation));
afterEach(() => document.removeEventListener("click", stopNavigation));

afterEach(() => {
  cleanup();
  vi.mocked(track).mockClear();
});

function renderMenu(lang: Lang, path: string) {
  route.path = path;
  render(
    <LangContext.Provider value={lang}>
      <TimelineMenu />
    </LangContext.Provider>
  );
  return screen.getByRole("button", { name: /timeline/i });
}

async function open(lang: Lang, path: string) {
  const trigger = renderMenu(lang, path);
  fireEvent.click(trigger);
  const dialog = await screen.findByRole("dialog");
  return { trigger, dialog };
}

describe("TimelineMenu", () => {
  it("is a closed disclosure button, not a menu", () => {
    const trigger = renderMenu("en", "/");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("role")).toBeNull();
  });

  it("offers the news, papers, and models timelines", async () => {
    const { dialog } = await open("vi", "/");
    const links = within(dialog).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["AI;DR", "/?lang=vi"],
      ["Paper trong ngày", "/papers?lang=vi"],
      ["Model", "/models?lang=vi"],
    ]);
  });

  it.each([
    ["/", "AI;DR"],
    ["/papers", "Paper of the day"],
    ["/papers/2026-12-10", "Paper of the day"],
    ["/models", "Models"],
    ["/models/openai/gpt-5", "Models"],
  ])("marks the timeline for %s as the current page", async (path, name) => {
    const { dialog } = await open("en", path);
    const current = within(dialog)
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent)).toEqual([name]);
  });

  it.each([
    ["en", "/", "AI;DR"],
    ["en", "/papers", "Paper of the day"],
    ["vi", "/papers", "Paper trong ngày"],
    ["en", "/models", "Models"],
    ["vi", "/models", "Model"],
    ["en", "/models/openai/gpt-5", "Models"],
  ] as const)(
    "puts the current timeline label inside the trigger (%s %s)",
    (lang, path, label) => {
      const trigger = renderMenu(lang, path);
      expect(trigger.textContent).toContain(label);
      expect(trigger.getAttribute("aria-label")).toContain(label);
    }
  );

  it("tracks the click and closes the panel", async () => {
    const { trigger, dialog } = await open("en", "/");
    fireEvent.click(
      within(dialog).getByRole("link", { name: "Paper of the day" })
    );
    expect(track).toHaveBeenCalledWith("nav_click", {
      to: "/papers",
      placement: "timeline_menu",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on Escape", async () => {
    const { dialog } = await open("en", "/");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
