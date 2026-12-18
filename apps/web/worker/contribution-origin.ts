import { parseClientHeader } from "../src/lib/usage.js";

const ORIGIN_RE = /^[a-z][a-z0-9]{0,15}(?:\.[a-z][a-z0-9]{0,15}){0,4}$/;

export interface ContributionOrigin {
  origin: string;
  detail: string | null;
}

function cleanOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const origin = value.trim().toLowerCase();
  return ORIGIN_RE.test(origin) ? origin : null;
}

function under(origin: string, prefix: string): boolean {
  return origin === prefix || origin.startsWith(`${prefix}.`);
}

function detailOf(
  fields: Record<string, string | null | undefined>
): string | null {
  const detail: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!value) continue;
    detail[key] = value.slice(0, 80);
  }
  return Object.keys(detail).length > 0 ? JSON.stringify(detail) : null;
}

/** The caller may name a surface under its own prefix. A browser cannot
 *  claim `ios.share`, and the email worker is the only path that writes
 *  `email`. A new surface is a new suffix, not a new column. */
export function resolveContributionOrigin(input: {
  channel: "http" | "email";
  claimed?: unknown;
  clientHeader?: string | null;
  forwarded?: boolean;
  fromDomain?: string | null;
}): ContributionOrigin {
  if (input.channel === "email") {
    return {
      origin: input.forwarded ? "email.forward" : "email",
      detail: detailOf({
        mailbox: "submit",
        from_domain: input.fromDomain,
      }),
    };
  }
  const claimed = cleanOrigin(input.claimed);
  const client = parseClientHeader(input.clientHeader ?? null);
  let origin = "web";
  if (client?.client === "ios-app" || client?.client === "ios-dev") {
    origin = claimed && under(claimed, "ios") ? claimed : "ios.app";
  } else if (client?.client === "chrome-extension") {
    origin =
      claimed && (under(claimed, "extension") || under(claimed, "chrome"))
        ? claimed
        : "extension";
  } else if (claimed && (under(claimed, "web") || under(claimed, "agent"))) {
    origin = claimed;
  }
  const surface = origin.includes(".")
    ? origin.slice(origin.lastIndexOf(".") + 1)
    : origin;
  return {
    origin,
    detail: detailOf({
      client: client?.client,
      version: client?.appVersion,
      surface,
    }),
  };
}

export function emailDomain(address: string | null | undefined): string | null {
  if (!address) return null;
  const angled = address.match(/<([^>]+)>/);
  const raw = (angled?.[1] ?? address).trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  if (at < 1 || at === raw.length - 1) return null;
  const domain = raw.slice(at + 1);
  return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) ? domain.slice(0, 80) : null;
}
