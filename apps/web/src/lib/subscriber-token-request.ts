const SUBSCRIBER_TOKEN_PARAMS: ReadonlyMap<string, readonly string[]> = new Map(
  [
    ["/subscribe", ["settings", "unsubscribe"]],
    ["/api/subscribe", ["token"]],
    ["/api/subscribe/confirm", ["token"]],
    ["/feedback", ["t"]],
  ]
);

export function isSubscriberTokenRequest(
  pathname: string,
  search = ""
): boolean {
  const path = pathname.toLowerCase().replace(/(.)\/+$/, "$1");
  const names = SUBSCRIBER_TOKEN_PARAMS.get(path);
  if (!names) return false;
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search
  );
  return names.some((name) => params.has(name));
}
