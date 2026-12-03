/**
 * Browser hardening headers for HTML documents. The full CSP is report-only:
 * the analytics loaders, Clerk and the YouTube embeds make an enforcing policy
 * a guess until reports show what the pages really load. Only
 * `frame-ancestors` is enforced, in its own header, because the browser
 * ignores it inside a report-only policy. HSTS is left to the Cloudflare zone
 * setting.
 */

const REPORT_ONLY_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://*.posthog.com https://*.clerk.accounts.dev https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://*.posthog.com https://*.clerk.accounts.dev",
  "frame-src https://www.youtube-nocookie.com https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const ENFORCED_CSP = "frame-ancestors 'self'";

function isHtml(response: Response): boolean {
  return (response.headers.get("content-type") ?? "")
    .toLowerCase()
    .includes("text/html");
}

export function withSecurityHeaders(response: Response): Response {
  if (!isHtml(response)) return response;
  const out = new Response(response.body, response);
  out.headers.set("X-Content-Type-Options", "nosniff");
  // Private pages already say `no-referrer`; keep the stricter value.
  if (!out.headers.has("Referrer-Policy")) {
    out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  if (!out.headers.has("Content-Security-Policy")) {
    out.headers.set("Content-Security-Policy", ENFORCED_CSP);
  }
  out.headers.set("Content-Security-Policy-Report-Only", REPORT_ONLY_CSP);
  return out;
}
