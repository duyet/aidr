export const CLOUDFLARE_AUTHSERV = /(^|\.)(cloudflare\.net|cloudflare\.com)$/i;

interface MailHeader {
  key: string;
  value: string;
}

interface AuthResults {
  dkim: Array<{ result: string; domain: string | null }>;
  spf: { result: string; mailfromDomain: string | null } | null;
  dmarc: string | null;
}

function domainOf(address: string): string | null {
  const at = address.lastIndexOf("@");
  if (at < 0) return null;
  const domain = address
    .slice(at + 1)
    .trim()
    .toLowerCase();
  return domain || null;
}

function parseAuthResults(value: string): {
  authserv: string;
  results: AuthResults;
} {
  const unfolded = value.replace(/\r?\n[ \t]+/g, " ").replace(/\([^)]*\)/g, "");
  const parts = unfolded.split(";").map((part) => part.trim());
  const authserv = (parts.shift() ?? "").split(/\s+/)[0]?.toLowerCase() ?? "";
  const results: AuthResults = { dkim: [], spf: null, dmarc: null };
  for (const part of parts) {
    const method = part.match(/^(dkim|spf|dmarc)\s*=\s*([a-z]+)/i);
    if (!method) continue;
    const name = method[1].toLowerCase();
    const result = method[2].toLowerCase();
    const prop = (key: string) =>
      part
        .match(
          new RegExp(`${key.replace(".", "\\.")}\\s*=\\s*"?([^\\s";]+)`, "i")
        )?.[1]
        ?.toLowerCase() ?? null;
    if (name === "dkim") {
      results.dkim.push({ result, domain: prop("header.d") });
    } else if (name === "spf") {
      const mailfrom = prop("smtp.mailfrom");
      results.spf = {
        result,
        mailfromDomain: mailfrom
          ? mailfrom.includes("@")
            ? domainOf(mailfrom)
            : mailfrom
          : null,
      };
    } else {
      results.dmarc = result;
    }
  }
  return { authserv, results };
}

function aligned(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export function isAuthenticatedSender(
  headers: MailHeader[],
  fromAddress: string
): boolean {
  const fromDomain = domainOf(fromAddress);
  if (!fromDomain) return false;
  let parsed: ReturnType<typeof parseAuthResults> | null = null;
  for (const entry of headers) {
    const key = entry.key.toLowerCase();
    if (key === "received") break;
    if (key !== "authentication-results") continue;
    const candidate = parseAuthResults(entry.value);
    if (CLOUDFLARE_AUTHSERV.test(candidate.authserv)) {
      parsed = candidate;
      break;
    }
  }
  if (!parsed) return false;
  const { results } = parsed;
  if (results.dmarc === "fail") return false;
  const dkimOk = results.dkim.some(
    (entry) =>
      entry.result === "pass" &&
      entry.domain !== null &&
      aligned(entry.domain, fromDomain)
  );
  const spfOk =
    results.spf?.result === "pass" &&
    results.spf.mailfromDomain !== null &&
    aligned(results.spf.mailfromDomain, fromDomain);
  return dkimOk || spfOk;
}
