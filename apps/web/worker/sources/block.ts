const CHALLENGE_BODY =
  /just a moment|attention required|cf-chl|verify you are human|captcha/i;

export function blockedBy(
  status: number,
  headers: Headers,
  body = ""
): string | null {
  if (headers.get("cf-mitigated")) return "Cloudflare challenge";
  if (status === 429) return "rate limited";
  if (status === 403 && headers.get("x-ratelimit-remaining") === "0")
    return "rate limited";
  if (status === 401 || status === 403 || status === 451)
    return "access refused";
  const html = (headers.get("content-type") ?? "")
    .toLowerCase()
    .includes("html");
  if (html && CHALLENGE_BODY.test(body.slice(0, 4096))) return "challenge page";
  return null;
}
