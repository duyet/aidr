import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LangContext } from "../lib/lang-context";
import { RELEASES } from "../lib/releases/index";
import type { Lang } from "../lib/types";
import { Route } from "./release.index";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      children,
      className,
      to,
      params,
    }: {
      children?: ReactNode;
      className?: string;
      to?: string;
      params?: { version?: string };
    }) =>
      createElement(
        "a",
        {
          className,
          href: params?.version ? `/release/${params.version}` : to,
        },
        children
      ),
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

describe("/release index", () => {
  it("lists every release newest first with a link to its page", () => {
    const html = render("en");
    const hrefs = [...html.matchAll(/href="\/release\/v([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(hrefs).toEqual(RELEASES.map((r) => r.version));
  });
});
