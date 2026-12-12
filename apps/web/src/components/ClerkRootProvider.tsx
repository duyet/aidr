import { ErrorBoundary } from "@aidr/ui";
import { useRouterState } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { resolveClerkProxyUrl } from "../lib/clerk-proxy-config";
import {
  type ClerkModule,
  ClerkModuleContext,
  getClerkPublishableKey,
  loadClerkModule,
  shouldMountClerk,
} from "../lib/clerk-user";
import { useLang } from "../lib/lang-context";
import { withLang } from "../lib/locale-url";
import type { Lang } from "../lib/types";

const CLERK_LOCALIZATION: Record<Lang, { locale: Lang }> = {
  en: { locale: "en" },
  vi: { locale: "vi" },
};

export function clerkProviderLocaleOptions(lang: Lang) {
  return {
    localization: CLERK_LOCALIZATION[lang],
    signInUrl: withLang("/sign-in", lang),
    signUpUrl: withLang("/sign-up", lang),
    signInFallbackRedirectUrl: withLang("/", lang),
    signUpFallbackRedirectUrl: withLang("/", lang),
  };
}

export function ClerkRootProvider({ children }: { children: ReactNode }) {
  const publishableKey = getClerkPublishableKey();
  const navigationLang = useLang();
  const localeOptions = clerkProviderLocaleOptions(navigationLang);
  const proxyUrl = resolveClerkProxyUrl(import.meta.env.CLERK_PROXY_URL);
  const [mod, setMod] = useState<ClerkModule | null>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const preloadClerk = useCallback(() => {
    if (publishableKey) loadClerkModule().catch(() => {});
  }, [publishableKey]);

  useEffect(() => {
    if (!publishableKey || mod) return;
    if (!shouldMountClerk(pathname, document.cookie)) return;
    let cancelled = false;
    loadClerkModule()
      .then((m) => {
        if (!cancelled) setMod(m);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [publishableKey, pathname, mod]);

  const withoutProvider = (
    <ClerkModuleContext.Provider
      value={{ mod: null, publishableKey, preloadClerk }}
    >
      {children}
    </ClerkModuleContext.Provider>
  );

  if (!mod || !publishableKey || (!proxyUrl && !import.meta.env.DEV)) {
    return withoutProvider;
  }

  return (
    <ErrorBoundary fallback={withoutProvider}>
      <ClerkModuleContext.Provider
        value={{ mod, publishableKey, preloadClerk }}
      >
        <mod.ClerkProvider
          publishableKey={publishableKey}
          proxyUrl={proxyUrl}
          {...localeOptions}
          appearance={{
            variables: {
              colorPrimary: "oklch(0.555 0.163 48.998)",
              borderRadius: "0.625rem",
            },
            elements: {
              socialButtonsBlockButton__apple: { display: "none" },
              socialButtonsIconButton__apple: { display: "none" },
            },
          }}
        >
          {children}
        </mod.ClerkProvider>
      </ClerkModuleContext.Provider>
    </ErrorBoundary>
  );
}
