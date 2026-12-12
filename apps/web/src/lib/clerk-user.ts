import type * as ClerkTanStack from "@clerk/tanstack-react-start";
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
} from "react";

type ClerkTanStackMod = typeof ClerkTanStack;

export type ClerkModule = ClerkTanStackMod & {
  SignedIn: (props: { children?: ReactNode }) => ReactNode;
  SignedOut: (props: { children?: ReactNode }) => ReactNode;
};

interface ClerkModuleState {
  mod: ClerkModule | null;
  publishableKey: string | undefined;
  preloadClerk: () => void;
}

const EMPTY_STATE: ClerkModuleState = {
  mod: null,
  publishableKey: undefined,
  preloadClerk: () => {},
};

function withSignedInOutCompat(mod: ClerkTanStackMod): ClerkModule {
  function SignedIn({ children }: { children?: ReactNode }) {
    return createElement(mod.Show, { when: "signed-in" }, children);
  }
  function SignedOut({ children }: { children?: ReactNode }) {
    return createElement(mod.Show, { when: "signed-out" }, children);
  }
  return { ...mod, SignedIn, SignedOut };
}

let clerkModulePromise: Promise<ClerkModule> | null = null;

export function loadClerkModule(): Promise<ClerkModule> {
  clerkModulePromise ??= import("@clerk/tanstack-react-start")
    .then(withSignedInOutCompat)
    .catch((err: unknown) => {
      clerkModulePromise = null;
      throw err;
    });
  return clerkModulePromise;
}

export const ClerkModuleContext = createContext<ClerkModuleState>(EMPTY_STATE);

export function useClerkModule(): ClerkModuleState {
  return useContext(ClerkModuleContext);
}

export function hasClerkSessionCookie(cookie: string): boolean {
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=");
    const name = (eq === -1 ? part : part.slice(0, eq)).trim();
    const value = eq === -1 ? "" : part.slice(eq + 1).trim();
    if (name.startsWith("__session") || name.startsWith("__clerk")) return true;
    if (name.startsWith("__client_uat") && value !== "0" && value !== "") {
      return true;
    }
  }
  return false;
}

const CLERK_ROUTE_PREFIXES = [
  "/sign-in",
  "/sign-up",
  "/account",
  "/contribute",
  "/mail",
  "/data",
];

export function routeNeedsClerk(pathname: string): boolean {
  return CLERK_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function requestNeedsClerk(method: string, pathname: string): boolean {
  if (method !== "GET" && method !== "HEAD") return true;
  if (pathname.startsWith("/api/") || pathname.startsWith("/_serverFn/")) {
    return true;
  }
  return routeNeedsClerk(pathname);
}

export function shouldMountClerk(pathname: string, cookie: string): boolean {
  return hasClerkSessionCookie(cookie) || routeNeedsClerk(pathname);
}

export function getClerkPublishableKey(): string | undefined {
  const env =
    typeof import.meta !== "undefined"
      ? ((import.meta as unknown as Record<string, unknown>).env as
          | Record<string, string>
          | undefined)
      : undefined;
  return env?.VITE_CLERK_PUBLISHABLE_KEY || env?.CLERK_PUBLISHABLE_KEY;
}

export function bearerHeaders(token: string | null) {
  return token ? { headers: { Authorization: `Bearer ${token}` } } : {};
}
