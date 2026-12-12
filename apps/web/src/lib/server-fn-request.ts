const DEFAULT_SERVER_FN_BASE = "/_serverFn/";

function serverFnBase(): string {
  const configured =
    typeof process === "undefined"
      ? undefined
      : process.env?.TSS_SERVER_FN_BASE;
  if (!configured?.startsWith("/")) {
    return DEFAULT_SERVER_FN_BASE;
  }
  return configured.endsWith("/") ? configured : `${configured}/`;
}

export function isServerFnPath(pathname: string): boolean {
  return pathname.startsWith(serverFnBase());
}

export function isServerFnBasePath(pathname: string): boolean {
  const base = serverFnBase();
  return pathname === base.slice(0, -1) || pathname === base;
}

export function isServerFnRequest(request: Request): boolean {
  return isServerFnPath(new URL(request.url).pathname);
}

const SAFE_SERVER_FN_ID = /^[A-Za-z0-9_-]{1,200}$/;

export function serverFnIdOf(pathname: string): string | null {
  const base = serverFnBase();
  if (!pathname.startsWith(base)) return null;
  const id = pathname.slice(base.length);
  if (id.length === 0 || id.includes("/")) return null;
  return SAFE_SERVER_FN_ID.test(id) ? id : null;
}

export function hasServerFnId(pathname: string): boolean {
  return serverFnIdOf(pathname) !== null;
}

export function hasServerFnMarker(request: Request): boolean {
  return request.headers.get("x-tsr-serverFn") === "true";
}
