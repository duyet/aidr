export const CLERK_PROXY_PATH = "/__clerk";

const PINNED_CLERK_ASSET_PATH =
  /^\/__clerk\/npm\/@clerk\/[a-z0-9-]+@\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?\/[^/]/i;

/**
 * A Clerk script the proxy serves from npm at an exact version, such as
 * `/__clerk/npm/@clerk/ui@1.47.2/dist/ui.browser.js`. The bytes of one
 * version never change, so every reader may share one copy. A floating
 * `@6` or `@1` names whatever is newest and does not match.
 */
export function isPinnedClerkAsset(pathname: string): boolean {
  return PINNED_CLERK_ASSET_PATH.test(pathname);
}

export const PINNED_CLERK_ASSET_CACHE_CONTROL =
  "public, max-age=31536000, immutable";

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "[::1]" || hostname === "::1") {
    return true;
  }

  const parts = hostname.split(".");
  return (
    parts.length === 4 &&
    parts[0] === "127" &&
    parts.every((part) => {
      if (!/^\d{1,3}$/.test(part)) return false;
      return Number(part) <= 255;
    })
  );
}

export function resolveClerkProxyUrl(
  value: string | undefined
): string | undefined {
  if (typeof value !== "string") return undefined;

  const raw = value.trim();
  if (
    !raw ||
    [...raw].some((character) => {
      const code = character.charCodeAt(0);
      return (
        code <= 0x1f ||
        code === 0x7f ||
        character === "\\" ||
        character === "?" ||
        character === "#"
      );
    })
  ) {
    return undefined;
  }

  if (raw.startsWith("/")) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return undefined;
  }

  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password ||
    (parsed.protocol === "http:" && !isLoopbackHostname(parsed.hostname))
  ) {
    return undefined;
  }

  if (
    parsed.pathname !== "/" &&
    parsed.pathname !== CLERK_PROXY_PATH &&
    parsed.pathname !== `${CLERK_PROXY_PATH}/`
  ) {
    return undefined;
  }

  parsed.pathname = CLERK_PROXY_PATH;
  parsed.search = "";
  parsed.hash = "";
  return parsed.toString();
}

export function requireClerkProxyUrl(value: string | undefined): string {
  const url = resolveClerkProxyUrl(value);
  if (!url) {
    throw new Error("CLERK_PROXY_URL must be an explicit trusted absolute URL");
  }
  return url;
}

/**
 * The proxy URL Vite bakes into both bundles for `mode`. `canonicalUrl` is
 * wrangler.toml's value; every build must match it exactly.
 *
 * Development uses only an explicit loopback proxy. Any other value,
 * including the production URL that .env.example carries, means no proxy.
 * The production proxy forwards with the live secret and cannot complete a
 * development instance's handshake (#630); without a proxy, dev keys talk
 * to their own Clerk Frontend API.
 */
export function clerkProxyUrlForMode(
  mode: string,
  configuredUrl: string | undefined,
  canonicalUrl: string
): string | undefined {
  if (mode === "development") {
    if (configuredUrl === undefined) return undefined;
    const url = requireClerkProxyUrl(configuredUrl);
    return isLoopbackHostname(new URL(url).hostname) ? url : undefined;
  }

  if (configuredUrl === undefined) return canonicalUrl;
  if (requireClerkProxyUrl(configuredUrl) !== canonicalUrl) {
    throw new Error("CLERK_PROXY_URL must match wrangler.toml for this build");
  }
  return canonicalUrl;
}
