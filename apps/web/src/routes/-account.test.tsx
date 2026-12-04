/**
 * /account is where the iPhone app sends a reader to delete their aidr.today
 * account (App Store guideline 5.1.1(v)). Signed in, it must mount Clerk's
 * <UserProfile>, which holds the Delete account control; signed out, it must
 * only offer sign-in.
 *
 * @vitest-environment happy-dom
 */
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ClerkModule, ClerkModuleContext } from "../lib/clerk-user";
import { LangContext } from "../lib/lang-context";
import type { Lang } from "../lib/types";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: () => ReactNode }) => ({
    options,
  }),
  Link: ({
    children,
    search,
  }: {
    children: ReactNode;
    search: Record<string, string>;
  }) => (
    <a href={`/sign-in?${new URLSearchParams(search).toString()}`}>
      {children}
    </a>
  ),
}));

const { Route } = (await import("./account")) as unknown as {
  Route: { options: { component: () => ReactNode } };
};

function clerk(signedIn: boolean): ClerkModule {
  return {
    UserProfile: ({ routing }: { routing?: string }) => (
      <div data-testid="user-profile" data-routing={routing} />
    ),
    SignedIn: ({ children }: { children?: ReactNode }) =>
      signedIn ? <>{children}</> : null,
    SignedOut: ({ children }: { children?: ReactNode }) =>
      signedIn ? null : <>{children}</>,
  } as unknown as ClerkModule;
}

function page(lang: Lang, mod: ClerkModule | null) {
  const Page = Route.options.component;
  return render(
    <LangContext.Provider value={lang}>
      <ClerkModuleContext.Provider
        value={{ mod, publishableKey: "pk", preloadClerk: () => {} }}
      >
        <Page />
      </ClerkModuleContext.Provider>
    </LangContext.Provider>
  );
}

afterEach(cleanup);

describe("/account", () => {
  it("mounts Clerk's UserProfile for a signed-in reader", () => {
    page("en", clerk(true));
    expect(screen.getByTestId("user-profile").dataset.routing).toBe("hash");
    expect(screen.queryByText("Sign in")).toBeNull();
    expect(screen.getByRole("heading").textContent).toBe(
      "Your aidr.today account"
    );
  });

  it("offers only sign-in, returning here in the same language, when signed out", () => {
    page("vi", clerk(false));
    expect(screen.queryByTestId("user-profile")).toBeNull();
    const link = screen.getByText("Đăng nhập").closest("a");
    const search = new URLSearchParams(
      link?.getAttribute("href")?.split("?")[1]
    );
    expect(search.get("lang")).toBe("vi");
    expect(search.get("redirect_url")).toBe("/account?lang=vi");
  });

  it("never falls back between languages", () => {
    page("vi", null);
    expect(screen.getByRole("heading").textContent).toBe(
      "Tài khoản aidr.today của bạn"
    );
    expect(document.body.textContent).not.toContain("Delete account");
  });

  it("renders a plain sign-in link before Clerk loads, so the page always has an action", () => {
    page("en", null);
    const link = screen.getByText("Sign in").closest("a");
    expect(link?.getAttribute("href")).toBe(
      "/sign-in?lang=en&redirect_url=%2Faccount%3Flang%3Den"
    );
    expect(screen.queryByTestId("user-profile")).toBeNull();
  });
});
