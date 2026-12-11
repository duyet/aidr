/**
 * /changelog used to redirect to /release. It is the unified timeline now:
 * the server renders every entry with its anchor (search and filters only
 * hide entries in the browser), pictures are lazy and sized, and the page
 * is English in full whatever the reader's language is.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import generated from "../content/changelog/generated.json";
import { CHANGELOG_ENTRIES } from "../lib/changelog/entries";
import { LangContext } from "../lib/lang-context";
import type { Lang } from "../lib/types";
import { Route } from "./changelog";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, to }: { children?: ReactNode; to?: string }) =>
      createElement("a", { href: to }, children),
  };
});

function render(lang: Lang): string {
  const Page = Route.options.component as () => React.ReactElement;
  return renderToStaticMarkup(
    <LangContext.Provider value={lang}>
      <Page />
    </LangContext.Provider>
  );
}

describe("/changelog", () => {
  it("is a page, not a redirect", () => {
    expect(Route.options.beforeLoad).toBeUndefined();
  });

  it("renders every entry with its anchor", () => {
    const html = render("en");
    for (const entry of CHANGELOG_ENTRIES) {
      expect(html).toContain(`id="${entry.id}"`);
      expect(html).toContain(`href="#${entry.id}"`);
    }
    expect(html).not.toContain(" hidden=");
  });

  it("keeps the way to the release pages and offers the feed", () => {
    const html = render("en");
    expect(html).toContain('href="/release"');
    expect(html).toContain('href="/release/v0.1.23?lang=en"');
    expect(html).toContain('href="/changelog.xml?lang=en"');
  });

  it("gives a Vietnamese reader the same full English page", () => {
    const html = render("vi");
    expect(html).toBe(render("en"));
    expect(html).toMatch(/^<div lang="en"/);
    for (const item of generated.flatMap((entry) => entry.items)) {
      expect(html).toContain(
        renderToStaticMarkup(<li>{item.en}</li>).slice(4, -5)
      );
    }
  });

  it("serves English captures, lazy and sized", () => {
    const html = render("vi");
    expect(html).toContain("/media/changelog/ios/v0.1.28/today-en.webp");
    expect(html).not.toMatch(/\/media\/changelog\/[^"]*-vi\.webp/);
    for (const img of html.match(/<img[^>]*>/g) ?? []) {
      expect(img).toContain('loading="lazy"');
      expect(img).toMatch(/width="\d+"/);
      expect(img).toMatch(/height="\d+"/);
    }
  });

  it("offers filter groups with data and drops empty ones", () => {
    const html = render("en");
    for (const label of [
      "Stage",
      "Product",
      "Feature",
      "Model",
      "iPhone app",
    ]) {
      expect(html).toContain(label);
    }
    expect(html).not.toContain(">CLI<");
  });
});
