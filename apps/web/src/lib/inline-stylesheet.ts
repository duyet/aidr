export type AssetsFetcher = {
  fetch: (request: Request) => Promise<Response>;
};

const STYLESHEET_LINK = /<link\b[^>]*\brel="stylesheet"[^>]*>/g;

const sheets = new Map<string, Promise<string | null>>();

function isBuiltSheet(href: string): boolean {
  return /^\/assets\/[^/?#]+\.css$/.test(href);
}

async function fetchSheet(
  assets: AssetsFetcher,
  href: string
): Promise<string | null> {
  const res = await assets.fetch(
    new Request(`https://assets.local${href}`, {
      method: "GET",
      headers: { Accept: "*/*" },
    })
  );
  const type = res.headers.get("Content-Type") ?? "";
  if (!res.ok || !type.includes("text/css")) return null;
  return res.text();
}

function loadSheet(
  assets: AssetsFetcher,
  href: string
): Promise<string | null> {
  let sheet = sheets.get(href);
  if (!sheet) {
    sheet = fetchSheet(assets, href).catch(() => null);
    sheets.set(href, sheet);
    void sheet.then((css) => {
      if (css === null) sheets.delete(href);
    });
  }
  return sheet;
}

export function clearInlinedSheets(): void {
  sheets.clear();
}

export async function inlineStylesheets(
  head: string,
  assets: AssetsFetcher
): Promise<string> {
  const links = [...head.matchAll(STYLESHEET_LINK)].map((m) => m[0]);
  let out = head;
  for (const tag of links) {
    const href = /\shref="([^"]*)"/.exec(tag)?.[1];
    if (!href || !isBuiltSheet(href)) continue;
    const css = await loadSheet(assets, href);
    if (css === null || /<\/style/i.test(css)) continue;
    const off = tag.replace(/\s*\/?>$/, ' media="not all"/>');
    out = out.replace(tag, () => `<style>${css}</style>${off}`);
  }
  return out;
}
