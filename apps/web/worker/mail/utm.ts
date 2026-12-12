import { DEFAULT_LANG } from "../../src/lib/lang.js";
import { withSiteLang } from "../../src/lib/locale-url.js";
import type { Lang } from "../../src/lib/types.js";
import { withUtm } from "../utm.js";

export type MailUtmKind = "digest" | "welcome" | "notes";

export interface MailUtmOptions {
  content?: string;
  campaign?: string;
  external?: boolean;
}

export function withMailUtm(
  url: string,
  kind: MailUtmKind,
  lang: Lang = DEFAULT_LANG,
  opts: MailUtmOptions = {}
): string {
  return withUtm(
    withSiteLang(url, lang),
    {
      source: "email",
      medium: kind,
      campaign: opts.campaign ?? kind,
      content: opts.content,
    },
    { external: opts.external }
  );
}
