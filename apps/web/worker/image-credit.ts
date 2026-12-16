// The picture file often lives on a CDN, an image subdomain, or an aggregator's
// card host. The credit is the site that posted the content, taken from the
// story's stored sources. The site and the app both show this label.

const CDN_SUFFIXES = [
  "twimg.com",
  "googleapis.com",
  "googleusercontent.com",
  "gstatic.com",
  "cloudfront.net",
  "wp.com",
  "fbcdn.net",
  "akamaihd.net",
  "imgur.com",
  "bwbx.io",
  "ctfassets.net",
  "substackcdn.com",
  "githubassets.com",
  "ytimg.com",
  "ggpht.com",
  "cnbcfm.com",
  "mediacdn.vn",
];

const IMAGE_PREFIXES = [
  "static.",
  "images.",
  "image.",
  "img.",
  "cdn.",
  "cdn-",
  "media.",
  "assets.",
  "imageio.",
  "opengraph.",
  "platform.",
  "thumbnails.",
];

/** Hosts that republish someone else's post. Not the posting domain. */
const AGGREGATORS = new Set([
  "marketbrief.now",
  "huggingnews.com",
  "techmeme.com",
]);

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}

export function isImageCdn(host: string): boolean {
  const name = host.toLowerCase();
  return CDN_SUFFIXES.some(
    (suffix) => name === suffix || name.endsWith(`.${suffix}`)
  );
}

export function isImageHost(host: string): boolean {
  const name = host.toLowerCase();
  if (isImageCdn(name)) return true;
  return IMAGE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

function isAggregator(host: string): boolean {
  return AGGREGATORS.has(host.toLowerCase());
}

function isContentHost(host: string | null): host is string {
  return host != null && !isImageHost(host) && !isAggregator(host);
}

function isTwitterCdn(host: string): boolean {
  return host === "twimg.com" || host.endsWith(".twimg.com");
}

function isStatusPost(url: string | null | undefined): boolean {
  const host = hostOf(url);
  return host === "x.com" || host === "twitter.com";
}

function statusId(url: string): string | null {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    const index = parts.indexOf("status");
    const id = index >= 0 ? parts[index + 1] : undefined;
    return id && /^\d{15,22}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** `gemini-decision-2` from `gemini-decision-2__key-art.width-1300.png`. */
function pictureSlug(url: string | null | undefined): string | null {
  if (!url) return null;
  let file = "";
  try {
    file = new URL(url).pathname.split("/").pop() ?? "";
  } catch {
    return null;
  }
  const base = file.replace(/\.[^.]+$/, "").toLowerCase();
  const head = base.split("_")[0] ?? base;
  if (head.length < 8) return null;
  if (!/[a-z]/i.test(head)) return null;
  if (!head.includes("-") && !/\d/.test(head)) return null;
  return head;
}

/** `media.wired.com` → `wired.com`. An aggregator parent is not a credit. */
function contentParent(host: string): string | null {
  let name = host.toLowerCase();
  for (let i = 0; i < 3; i++) {
    const prefix = IMAGE_PREFIXES.find((item) => name.startsWith(item));
    if (!prefix) break;
    const next = name.slice(prefix.length);
    if (!next.includes(".")) break;
    name = next;
  }
  return isContentHost(name) && name !== host.toLowerCase() ? name : null;
}

function creditLabel(url: string | null | undefined): string | null {
  const host = hostOf(url);
  if (!url || !host || isImageHost(host) || isAggregator(host)) return null;
  if (host === "x.com" || host === "twitter.com") {
    try {
      const name = new URL(url).pathname.split("/").filter(Boolean)[0];
      if (name && name !== "status") return `${host}/${name}`;
    } catch {
      return null;
    }
    return null;
  }
  return host;
}

function statusCredit(
  picture: string | null,
  sources: string[]
): string | null {
  const ids = new Set(picture?.match(/\d{15,22}/g) ?? []);
  if (ids.size > 0) {
    const matched = sources.find((url) => {
      const id = statusId(url);
      return id != null && ids.has(id);
    });
    const label = creditLabel(matched);
    if (label) return label;
  }
  return null;
}

function looksLikeTweetFile(
  picture: string | null,
  host: string | null
): boolean {
  if (host && isTwitterCdn(host)) return true;
  if (!picture) return false;
  return (
    /\/story-media\/\d{15,22}\//.test(picture) || /\/card_img\//.test(picture)
  );
}

export function imageCredit(input: {
  picture?: string | null;
  article?: string | null;
  sources?: Array<string | null | undefined>;
}): string | null {
  const picture = input.picture ?? null;
  const article = input.article ?? null;
  const sources = (input.sources ?? []).filter(
    (url): url is string => typeof url === "string" && url.length > 0
  );
  const pictureHost = hostOf(picture);
  const articleHost = hostOf(article);
  const pictureNeedsPost =
    pictureHost == null ||
    isImageHost(pictureHost) ||
    isAggregator(pictureHost);
  if (!pictureNeedsPost) return pictureHost;

  const posted = statusCredit(picture, sources);
  if (posted) return posted;

  if (
    looksLikeTweetFile(picture, pictureHost) ||
    (articleHost && isTwitterCdn(articleHost))
  ) {
    const post =
      sources.find(isStatusPost) ?? (isStatusPost(article) ? article : null);
    const label = creditLabel(post);
    if (label) return label;
  }

  const slug = picture ? pictureSlug(picture) : null;
  if (slug) {
    const blog = sources.find((url) => {
      const host = hostOf(url);
      if (!isContentHost(host) || isStatusPost(url)) return false;
      try {
        return new URL(url).pathname.toLowerCase().includes(slug);
      } catch {
        return false;
      }
    });
    const label = creditLabel(blog);
    if (label) return label;
  }

  if (isContentHost(articleHost)) return articleHost;
  const other = sources.find((url) => isContentHost(hostOf(url)));
  const otherLabel = creditLabel(other);
  if (otherLabel) return otherLabel;
  if (pictureHost) {
    const parent = contentParent(pictureHost);
    if (parent) return parent;
  }
  return null;
}
