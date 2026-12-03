/**
 * Before Clerk's SDK loads the shell must still offer a working sign-in link
 * and show the link it was opened with, or a reader coming from the iPhone
 * app sees only a sentence and no way forward (SMOKE-2).
 *
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClerkModuleContext } from "../../lib/clerk-user";
import { LangContext } from "../../lib/lang-context";
import type { Lang } from "../../lib/types";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/x">{children}</a>,
}));

vi.mock("../submit/SubmitGate", () => ({ SubmitGate: () => null }));

const { ContributeShell } = await import("./ContributeShell");

function shell(
  lang: Lang,
  props: { mode: "list" | "new"; initialUrl?: string }
) {
  return render(
    <LangContext.Provider value={lang}>
      <ClerkModuleContext.Provider
        value={{ mod: null, publishableKey: undefined, preloadClerk: () => {} }}
      >
        <ContributeShell {...props} />
      </ClerkModuleContext.Provider>
    </LangContext.Provider>
  );
}

afterEach(cleanup);

describe("ContributeShell before Clerk loads", () => {
  it("links to sign-in, back to the form with the received link", () => {
    shell("vi", { mode: "new", initialUrl: "https://example.com/story" });
    const link = screen.getByText("Đăng nhập để gửi bài").closest("a");
    const href = new URL(
      link?.getAttribute("href") ?? "",
      "https://aidr.today"
    );
    expect(href.pathname).toBe("/sign-in");
    expect(href.searchParams.get("lang")).toBe("vi");
    const back = new URL(
      href.searchParams.get("redirect_url") ?? "",
      "https://aidr.today"
    );
    expect(back.pathname).toBe("/contribute/new");
    expect(back.searchParams.get("url")).toBe("https://example.com/story");
    expect(screen.getByText("https://example.com/story")).toBeTruthy();
    expect(document.body.textContent).toContain("Liên kết đã nhận");
  });

  it("tells an AI reader about llms.txt in the page language", () => {
    shell("vi", { mode: "list" });
    expect(document.body.textContent).toContain(
      "Nếu bạn là AI, hãy đọc llms.txt."
    );
    expect(document.body.textContent).not.toContain("If you are AI");
    cleanup();
    shell("en", { mode: "list" });
    expect(document.body.textContent).toContain(
      "If you are AI, please read llms.txt."
    );
  });

  it("returns to the list page when no link was received", () => {
    shell("en", { mode: "list" });
    const link = screen.getByText("Sign in to submit").closest("a");
    const href = new URL(
      link?.getAttribute("href") ?? "",
      "https://aidr.today"
    );
    expect(href.searchParams.get("redirect_url")).toBe("/contribute?lang=en");
    expect(document.body.textContent).not.toContain("Link received");
  });
});
