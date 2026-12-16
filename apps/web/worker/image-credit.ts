// The picture file often lives on a CDN. The credit is the blog or the post
// that published it, taken from the story's stored sources. The site and the
// app both show this label, so neither client invents its own.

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
];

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

function isTwitterCdn(host: string): boolean {
  return host === "twimg.com" || host.endsWith(".twimg.com");
}

function isStatusPost(url: string | null | undefined): boolean {
  const host = hostOf(url);
  return host === "x.com" || host === "twitter.com";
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

function creditLabel(url: string | null | undefined): string | null {
  const host = hostOf(url);
  if (!url || !host || isImageCdn(host)) return null;
  if (host === "x.com" || host === "twitter.com") {
    try {
      const name = new URL(url).pathname.split("/").filter(Boolean)[0];
      if (name) return `${host}/${name}`;
    } catch {
      return host;
    }
  }
  return host;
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
  const pictureIsCdn = pictureHost != null && isImageCdn(pictureHost);
  const articleIsCdn = articleHost != null && isImageCdn(articleHost);
  if (pictureIsCdn || articleIsCdn) {
    const twitter =
      (pictureHost != null && isTwitterCdn(pictureHost)) ||
      (articleHost != null && isTwitterCdn(articleHost));
    if (twitter) {
      const post =
        sources.find(isStatusPost) ?? (isStatusPost(article) ? article : null);
      const label = creditLabel(post);
      if (label) return label;
    }
    if (pictureIsCdn) {
      const slug = pictureSlug(picture);
      if (slug) {
        const blog = sources.find((url) => {
          const host = hostOf(url);
          if (!host || isImageCdn(host) || isStatusPost(url)) return false;
          try {
            return new URL(url).pathname.toLowerCase().includes(slug);
          } catch {
            return false;
          }
        });
        const label = creditLabel(blog);
        if (label) return label;
      }
    }
    const articleLabel = creditLabel(article);
    if (articleLabel) return articleLabel;
    const other = sources.find((url) => {
      const host = hostOf(url);
      return host != null && !isImageCdn(host);
    });
    return creditLabel(other);
  }
  return pictureHost ?? articleHost;
}
