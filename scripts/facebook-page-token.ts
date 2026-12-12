export interface FacebookPageAccount {
  id: string;
  name?: string;
  access_token?: string;
  tasks?: string[];
}

export function selectPage(
  pages: FacebookPageAccount[],
  pageId: string | undefined
): FacebookPageAccount {
  const wanted = pageId?.trim() ?? "";
  if (wanted) {
    const match = pages.find((page) => page.id === wanted);
    if (!match) {
      const known = pages.map((page) => page.id).join(", ") || "none";
      throw new Error(
        `FACEBOOK_PAGE_ID ${wanted} is not in /me/accounts (${known})`
      );
    }
    return match;
  }
  if (pages.length === 1 && pages[0]) return pages[0];
  const known = pages
    .map((page) => `${page.id}${page.name ? ` ${page.name}` : ""}`)
    .join("; ");
  throw new Error(
    `Set FACEBOOK_PAGE_ID. This user can manage ${pages.length} Pages: ${known}`
  );
}

export function upsertEnv(
  content: string,
  updates: Record<string, string>
): string {
  if (content.trim() === "") {
    const text = Object.entries(updates)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");
    return text.length === 0 ? "" : `${text}\n`;
  }
  const seen = new Set<string>();
  const lines = content.split("\n");
  const out = lines.map((line) => {
    const eq = line.indexOf("=");
    if (eq === -1) return line;
    const key = line.slice(0, eq).trim();
    if (!Object.hasOwn(updates, key)) return line;
    seen.add(key);
    return `${key}=${updates[key]}`;
  });
  const missing = Object.keys(updates).filter((key) => !seen.has(key));
  if (missing.length > 0) {
    if (out.length > 0 && out[out.length - 1] !== "") out.push("");
    for (const key of missing) out.push(`${key}=${updates[key]}`);
  }
  const text = out.join("\n");
  return text.endsWith("\n") || text.length === 0 ? text : `${text}\n`;
}

export function mask(value: string): string {
  if (value.length <= 8) return "****";
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

export function collidingBindings(text: string): string[] {
  return [
    ...text.matchAll(/Binding name '([A-Za-z0-9_]+)' already in use/g),
  ].flatMap((match) => (match[1] ? [match[1]] : []));
}

export function collidingBinding(text: string): string | undefined {
  return collidingBindings(text)[0];
}

export function collisionSkip(
  pending: readonly string[],
  text: string
): { keep: string[]; skipped: string[] } | undefined {
  const hit = new Set(collidingBindings(text));
  const skipped = pending.filter((key) => hit.has(key));
  if (skipped.length === 0) return undefined;
  const drop = new Set(skipped);
  return {
    keep: pending.filter((key) => !drop.has(key)),
    skipped,
  };
}

export function redactSecrets(text: string, secrets: string[]): string {
  let out = text;
  const unique = [...new Set(secrets.filter((secret) => secret.length >= 8))];
  unique.sort((a, b) => b.length - a.length);
  for (const secret of unique) out = out.split(secret).join("[redacted]");
  return out.replace(/EAA[A-Za-z0-9]+/g, "[redacted]");
}
