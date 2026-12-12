type GtagWindow = Window & {
  dataLayer?: ArrayLike<unknown>[];
  gtag?: (...args: unknown[]) => void;
};

export type GaHit = { en: string; tid: string[]; dl: string; dr: string };

export function gatewaySnippet(): void {
  const w = window as GtagWindow;
  w.dataLayer = w.dataLayer || [];
  const dataLayer = w.dataLayer;
  w.gtag = function gtag() {
    // biome-ignore lint/complexity/noArguments: gtag.js replays arguments objects
    dataLayer.push(arguments);
  };
  w.gtag("js", new Date());
  w.gtag("set", "developer_id.dYzg1YT", true);
  w.gtag("config", "G-22PGCY4GEG");
}

export function gaHits(): GaHit[] {
  const page: Record<string, unknown> = {};
  const hits: GaHit[] = [];
  const configured: string[] = [];
  const hit = (en: string, tid: string[], params: Record<string, unknown>) => {
    hits.push({
      en,
      tid,
      dl: String(params.page_location ?? page.page_location ?? location.href),
      dr: String(
        params.page_referrer ?? page.page_referrer ?? document.referrer
      ),
    });
  };
  for (const entry of (window as GtagWindow).dataLayer ?? []) {
    const [cmd, a, b] = Array.from(entry);
    const params = (b ?? {}) as Record<string, unknown>;
    if (cmd === "set" && typeof a === "object" && a) Object.assign(page, a);
    if (cmd === "config") {
      configured.push(String(a));
      if (params.send_page_view !== false) {
        hit("page_view", [String(a)], params);
      }
    }
    if (cmd === "event") {
      const tid =
        typeof params.send_to === "string"
          ? configured.filter((id) => id === params.send_to)
          : [...configured];
      hit(String(a), tid, params);
    }
  }
  return hits;
}
