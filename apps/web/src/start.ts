import { clerkMiddleware } from "@clerk/tanstack-react-start/server";
import { createMiddleware, createStart } from "@tanstack/react-start";
import { resolveClerkProxyUrl } from "./lib/clerk-proxy-config";
import { requestNeedsClerk } from "./lib/clerk-user";
import { isSubscriberTokenRequest } from "./lib/subscriber-token-request";

const configuredProxyUrl = resolveClerkProxyUrl(
  import.meta.env.CLERK_PROXY_URL
);

function clerkSecretConfigured(): boolean {
  return (
    typeof process !== "undefined" && Boolean(process.env?.CLERK_SECRET_KEY)
  );
}

export const startInstance = createStart(() => {
  if (import.meta.env.DEV && !clerkSecretConfigured()) return {};

  const clerk = clerkMiddleware(() => {
    if (configuredProxyUrl) return { proxyUrl: configuredProxyUrl };
    if (import.meta.env.DEV) return {};
    throw new Error("CLERK_PROXY_URL must be an absolute URL");
  });

  return {
    requestMiddleware: [
      createMiddleware().server((options) => {
        const url = new URL(options.request.url);
        if (
          isSubscriberTokenRequest(url.pathname, url.search) ||
          !requestNeedsClerk(options.request.method, url.pathname)
        ) {
          return options.next();
        }
        const runClerk = clerk.options.server;
        if (!runClerk) throw new Error("clerkMiddleware has no server handler");
        return runClerk(options);
      }),
    ],
  };
});
