import { afterEach, describe, expect, it, vi } from "vitest";
import {
  boundedPublicManifest,
  buildMediaManifest,
  canonicalizeMediaImageUrl,
  canonicalizeMediaUrl,
  decodeUrlEntities,
  firstImageUrl,
  isGeneratedOgCard,
  isGenericImageUrl,
  MAX_MEDIA_ASSETS,
  MAX_MEDIA_URL_LENGTH,
  mediaIdentityKey,
  parseMediaManifest,
  parseMediaMetadata,
  primaryThumbnailUrl,
  publicStoryMedia,
  serializeMediaManifest,
  storyImageIssue,
  withoutFallbackImages,
} from "../media.js";

describe("decodeUrlEntities", () => {
  it("decodes valid decimal and hex numeric entities", () => {
    expect(decodeUrlEntities("&#65;&#x42;&#x1F600;")).toBe("AB\u{1f600}");
  });

  it("leaves invalid and out-of-range numeric entities literal", () => {
    const invalid = "&#1114112; &#x110000; &#55296; &#xD800; &#x; &#; &#-1;";
    expect(decodeUrlEntities(invalid)).toBe(invalid);
  });
});

describe("canonicalizeMediaUrl", () => {
  it("normalizes host casing, fragments, tracking parameters, and query order", () => {
    expect(
      canonicalizeMediaUrl(
        " HTTPS://IMG.Example.test:443/story.jpg?b=2&amp;utm_source=rss&a=1#hero "
      )
    ).toBe("https://img.example.test/story.jpg?a=1&b=2");
  });

  it("rejects non-http, private, credentialed, and oversized URLs", () => {
    expect(canonicalizeMediaUrl("data:image/png;base64,abc")).toBeNull();
    expect(canonicalizeMediaUrl("http://127.0.0.1/image.jpg")).toBeNull();
    expect(
      canonicalizeMediaUrl("http://user:pass@example.com/image.jpg")
    ).toBeNull();
    expect(
      canonicalizeMediaUrl("https://example.com:8443/image.jpg")
    ).toBeNull();
    expect(
      canonicalizeMediaUrl(
        `https://example.com/${"x".repeat(MAX_MEDIA_URL_LENGTH)}`
      )
    ).toBeNull();
  });

  it("rejects IPv4-compatible, mapped, translated, NAT64, and special IPv6 literals", () => {
    for (const url of [
      "https://[::127.0.0.1]/image.jpg",
      "https://[::ffff:127.0.0.1]/image.jpg",
      "https://[::ffff:0:127.0.0.1]/image.jpg",
      "https://[64:ff9b::127.0.0.1]/image.jpg",
      "https://[2002:7f00:1::]/image.jpg",
      "https://[2001:0:4136:e378:8000:63bf:3fff:fdd2]/image.jpg",
    ]) {
      expect(canonicalizeMediaUrl(url), url).toBeNull();
    }
  });

  it("preserves CDN signature parameters while removing tracking parameters", () => {
    expect(
      canonicalizeMediaUrl(
        "https://cdn.example/image.jpg?utm_source=feed&X-Amz-Signature=abc&X-Amz-Expires=60"
      )
    ).toBe(
      "https://cdn.example/image.jpg?X-Amz-Expires=60&X-Amz-Signature=abc"
    );
  });
});

describe("buildMediaManifest", () => {
  it("removes an article URL accidentally classified as a media asset", () => {
    const articleUrl = "https://example.com/article?utm_source=rss";
    const manifest = buildMediaManifest(
      [
        { type: "image", url: articleUrl },
        { type: "image", url: "https://img.example/real.jpg" },
      ],
      { articleUrls: [articleUrl] }
    );
    expect(manifest.assets).toEqual([
      { type: "image", url: "https://img.example/real.jpg" },
    ]);
    expect(primaryThumbnailUrl(manifest, articleUrl, articleUrl)).toBe(
      "https://img.example/real.jpg"
    );
  });

  it("merges manifests without erasing a richer existing video poster", () => {
    const existing = buildMediaManifest([
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://img.example/poster.jpg",
      },
    ]);
    const incoming = buildMediaManifest([
      { type: "image", url: "https://img.example/alternate.jpg" },
    ]);
    expect(
      buildMediaManifest([...existing.assets, ...incoming.assets]).assets
    ).toEqual([
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://img.example/poster.jpg",
      },
      { type: "image", url: "https://img.example/alternate.jpg" },
    ]);
  });

  it("keeps image/video typing and nests a single video poster", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: "https://example.com/hero.jpg", priority: 1 },
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://example.com/poster.jpg",
        priority: 2,
      },
      { type: "image", url: "https://example.com/poster.jpg", priority: 3 },
    ]);

    expect(manifest.assets).toEqual([
      { type: "image", url: "https://example.com/hero.jpg" },
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://example.com/poster.jpg",
      },
    ]);
    expect(
      manifest.assets.filter((asset) => asset.type === "image")
    ).toHaveLength(1);
  });

  it("removes canonical and resized duplicates deterministically", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: "https://img.example/story.jpg?w=1200" },
      { type: "image", url: "https://IMG.example/story.jpg?w=300" },
      { type: "image", url: "https://img.example/story.jpg#fragment" },
    ]);
    expect(manifest.assets).toEqual([
      { type: "image", url: "https://img.example/story.jpg?w=1200" },
    ]);
  });

  it("keeps two different URLs even if they could serve the same bytes", () => {
    // Identity is the URL (host + path), never a content hash: the Worker does
    // not download media to compare it. A mirror or a renamed copy of the same
    // picture therefore stays as a second asset; only URL variants collapse.
    const manifest = buildMediaManifest([
      { type: "image", url: "https://img.example/story.jpg" },
      { type: "image", url: "https://mirror.example/story.jpg" },
      { type: "image", url: "https://img.example/copy-of-story.jpg" },
      { type: "image", url: "https://img.example/story.jpg?w=300" },
    ]);
    expect(manifest.assets.map((asset) => asset.url)).toEqual([
      "https://img.example/story.jpg",
      "https://mirror.example/story.jpg",
      "https://img.example/copy-of-story.jpg",
    ]);
  });

  it("drops generic logos and caps the ordered asset list", () => {
    const candidates = Array.from({ length: MAX_MEDIA_ASSETS + 4 }, (_, i) => ({
      type: "image" as const,
      url: `https://img.example/story-${i}.jpg`,
    }));
    candidates.push(
      { type: "image", url: "https://example.com/logo.png" },
      { type: "image", url: "https://example.com/favicon.png" },
      { type: "image", url: "https://example.com/site-icon.png" }
    );
    const manifest = buildMediaManifest(candidates);
    expect(manifest.assets).toHaveLength(MAX_MEDIA_ASSETS);
    expect(
      manifest.assets.some((asset) => /logo|favicon|site-icon/i.test(asset.url))
    ).toBe(false);
  });

  it("ignores unavailable/private candidates and keeps a valid legacy fallback", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: "http://127.0.0.1/unavailable.jpg" },
      { type: "video", url: "https://example.com/story.mp4" },
    ]);
    expect(manifest.assets).toEqual([
      { type: "video", url: "https://example.com/story.mp4" },
    ]);
    expect(
      primaryThumbnailUrl(manifest, "https://legacy.example/image.jpg")
    ).toBe("https://legacy.example/image.jpg");
  });
});

describe("parseMediaMetadata", () => {
  it("collects OG/Twitter, video, and valid JSON-LD candidates", () => {
    const candidates = parseMediaMetadata(`
      <meta property="og:image" content="https://example.com/hero.jpg">
      <meta name="twitter:image" content="https://example.com/alt.jpg">
      <meta property="og:video" content="https://example.com/story.mp4">
      <script type="application/ld+json">
        {"@type":"VideoObject","contentUrl":"https://example.com/story.mp4",
         "thumbnailUrl":"https://example.com/poster.jpg"}
      </script>
    `);
    const manifest = buildMediaManifest(candidates);
    expect(manifest.assets.map((asset) => asset.type)).toEqual([
      "image",
      "image",
      "video",
    ]);
    expect(
      manifest.assets.find((asset) => asset.type === "video")
    ).toMatchObject({
      type: "video",
      poster_url: "https://example.com/poster.jpg",
    });
    expect(firstImageUrl(manifest)).toBe("https://example.com/hero.jpg");
  });

  it("ignores malformed JSON-LD while retaining valid metadata", () => {
    const candidates = parseMediaMetadata(`
      <meta property="og:image" content="https://example.com/hero.jpg">
      <script type="application/ld+json">{not json}</script>
    `);
    expect(buildMediaManifest(candidates).assets).toEqual([
      { type: "image", url: "https://example.com/hero.jpg" },
    ]);
  });

  it("keeps a video-only OG candidate and uses its poster as the thumbnail", () => {
    const manifest = buildMediaManifest(
      parseMediaMetadata(`
        <meta property="og:video" content="https://example.com/story.mp4">
        <meta property="og:video:secure_url" content="https://example.com/story.mp4">
      `)
    );
    expect(manifest.assets).toEqual([
      { type: "video", url: "https://example.com/story.mp4" },
    ]);
    expect(
      primaryThumbnailUrl(manifest, "https://legacy.example/old.jpg")
    ).toBe("https://legacy.example/old.jpg");
  });

  it("supports video-only JSON-LD with a nested poster", () => {
    const manifest = buildMediaManifest(
      parseMediaMetadata(`
        <script type="application/ld+json">
          {"@type":"VideoObject","contentUrl":"https://example.com/story.mp4",
           "thumbnailUrl":"https://example.com/poster.jpg"}
        </script>
      `)
    );
    expect(manifest.assets).toEqual([
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://example.com/poster.jpg",
      },
    ]);
    expect(primaryThumbnailUrl(manifest)).toBe(
      "https://example.com/poster.jpg"
    );
  });

  it("normalizes qualified JSON-LD @types and rejects article URLs", () => {
    const manifest = buildMediaManifest(
      parseMediaMetadata(`
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"https://schema.org/NewsArticle",
           "url":"https://example.com/article","image":["https://example.com/article"]}
        </script>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"https://schema.org/ImageObject",
           "contentUrl":"https://img.example/qualified.jpg"}
        </script>
      `)
    );
    expect(manifest.assets).toEqual([
      { type: "image", url: "https://img.example/qualified.jpg" },
    ]);
  });

  it("does not treat a NewsArticle/Article page URL as an image", () => {
    const manifest = buildMediaManifest(
      parseMediaMetadata(`
        <script type="application/ld+json">
          {"@type":"NewsArticle","url":"https://example.com/article",
           "headline":"A story"}
        </script>
      `)
    );
    expect(manifest.assets).toEqual([]);
  });

  it("keeps a video on an image CDN host typed as video", () => {
    const candidates = parseMediaMetadata(`
      <video><source src="https://images.ctfassets.net/x/clip.mp4" type="video/mp4"></video>
      <video src="https://cdn.example.com/user-images/demo.webm"></video>
    `);
    expect(candidates.map(({ type, url }) => ({ type, url }))).toEqual([
      { type: "video", url: "https://images.ctfassets.net/x/clip.mp4" },
      { type: "video", url: "https://cdn.example.com/user-images/demo.webm" },
    ]);
  });

  it("types a video-tag source as image only from an image MIME or extension", () => {
    const candidates = parseMediaMetadata(`
      <video><source src="https://example.com/a" type="image/gif"></video>
      <video src="https://example.com/loop.gif"></video>
    `);
    expect(candidates.map(({ type }) => type)).toEqual(["image", "image"]);
  });
});

describe("stored media manifests", () => {
  it("treats malformed JSON as empty and falls back to legacy image_url", () => {
    const manifest = parseMediaManifest(
      "{not-json",
      "https://img.example/legacy.jpg?b=2&amp;a=1"
    );
    expect(manifest.assets).toEqual([
      { type: "image", url: "https://img.example/legacy.jpg?a=1&b=2" },
    ]);
  });

  it("does not use a generic logo as the legacy image fallback", () => {
    const manifest = parseMediaManifest("[]", "https://img.example/logo.png");
    expect(manifest.assets).toEqual([]);
    expect(
      primaryThumbnailUrl(manifest, "https://img.example/logo.png")
    ).toBeNull();
  });

  it("uses a legacy image when a valid manifest contains only video", () => {
    const manifest = parseMediaManifest(
      JSON.stringify({
        version: 1,
        assets: [{ type: "video", url: "https://example.com/story.mp4" }],
      }),
      "https://img.example/legacy.jpg"
    );
    expect(manifest.assets).toEqual([
      { type: "image", url: "https://img.example/legacy.jpg" },
      { type: "video", url: "https://example.com/story.mp4" },
    ]);
  });

  it("does not let stale legacy image_url override a video poster", () => {
    const manifest = parseMediaManifest(
      JSON.stringify({
        version: 1,
        assets: [
          {
            type: "video",
            url: "https://example.com/story.mp4",
            poster_url: "https://img.example/poster.jpg",
          },
        ],
      }),
      "https://img.example/stale.jpg?utm_source=old"
    );
    expect(manifest.assets).toEqual([
      {
        type: "video",
        url: "https://example.com/story.mp4",
        poster_url: "https://img.example/poster.jpg",
      },
    ]);
    expect(primaryThumbnailUrl(manifest, "https://img.example/stale.jpg")).toBe(
      "https://img.example/poster.jpg"
    );
  });

  it("serializes a bounded normalized shape", () => {
    const serialized = serializeMediaManifest({
      version: 1,
      assets: [
        { type: "image", url: "https://example.com/a.jpg?utm_source=x" },
        { type: "video", url: "https://example.com/v.mp4" },
      ],
    });
    expect(JSON.parse(serialized)).toEqual({
      version: 1,
      assets: [
        { type: "image", url: "https://example.com/a.jpg" },
        { type: "video", url: "https://example.com/v.mp4" },
      ],
    });
  });
});

describe("generated share cards", () => {
  const marketbrief = "https://marketbrief.now/og/prime-agent-rust.png";
  const huggingnews = "https://huggingnews.com/og/story.png";
  const original = "https://primeintellect.ai/images/prime-agent-rust.jpg";

  // A cluster merges every source page's og:image. Aggregators render a
  // headline-on-card image per story, which says nothing the dialog does
  // not already say; only the original article's picture belongs there.
  it("drops aggregator cards when the cluster has a real image", () => {
    const merged = buildMediaManifest(
      [marketbrief, huggingnews, original].flatMap(
        (url) => buildMediaManifest([{ type: "image", url }]).assets
      )
    );
    expect(merged.assets).toEqual([{ type: "image", url: original }]);
  });

  it("keeps one card, the highest ranked, when cards are all there is", () => {
    const merged = buildMediaManifest(
      [marketbrief, huggingnews].flatMap(
        (url) => buildMediaManifest([{ type: "image", url }]).assets
      )
    );
    expect(merged.assets).toEqual([{ type: "image", url: marketbrief }]);
  });

  it("keeps one card next to a posterless video", () => {
    const video = { type: "video" as const, url: "https://example.com/a.mp4" };
    const manifest = buildMediaManifest([
      { type: "image", url: marketbrief },
      { type: "image", url: huggingnews },
      video,
    ]);
    expect(manifest.assets).toEqual([
      video,
      { type: "image", url: marketbrief },
    ]);
  });

  it("applies the one-card rule to stored manifests at render time", () => {
    const assets = [
      { type: "image", url: marketbrief },
      { type: "image", url: huggingnews },
    ];
    expect(withoutFallbackImages(assets)).toEqual([assets[0]]);
  });

  it("treats a video with a poster as better media than a card", () => {
    const video = {
      type: "video" as const,
      url: "https://example.com/demo.mp4",
      poster_url: "https://example.com/demo.jpg",
    };
    const manifest = buildMediaManifest([
      { type: "image", url: "https://example.com/api/og?title=x" },
      video,
    ]);
    expect(manifest.assets).toEqual([video]);
  });

  it("recognises generator paths, not ordinary article images", () => {
    expect(isGeneratedOgCard(marketbrief)).toBe(true);
    expect(isGeneratedOgCard("https://example.com/api/og?title=x")).toBe(true);
    expect(isGeneratedOgCard("https://example.com/og-card-launch.png")).toBe(
      true
    );
    expect(isGeneratedOgCard(original)).toBe(false);
    expect(isGeneratedOgCard("https://example.com/blog/logo-design.png")).toBe(
      false
    );
  });
});

describe("image-host uploads", () => {
  const wired =
    "https://media.wired.com/photos/6accff96fccc4c5244b94f14/master/pass/Muse-Wonder-Puts-Meta-Back-at-the-AI-Frontier-Business-2296209266.jpg";
  const verge =
    "https://platform.theverge.com/wp-content/uploads/sites/2/2026/10/STKB394_MUSE_AI_CVIRGINIA_D.png?crop=0%2C9.9676601489831%2C100%2C80.064679702034&quality=90&strip=all&w=1200";
  const imgur = "https://i.imgur.com/pWABPKr.png";

  // 2026-10-13 story 1: a Techmeme duplicate merged a desktop screenshot with
  // a browser tooltip baked in, and the video showed it as the third image.
  it("drops an imgur screenshot from a stored manifest that has article images", () => {
    const stored = JSON.stringify({
      version: 1,
      assets: [
        { type: "image", url: wired },
        { type: "image", url: verge },
        { type: "image", url: imgur },
        {
          type: "image",
          url: "https://pbs.twimg.com/amplify_video_thumb/2109669234620186624/img/I0IcBVeH6IpRclrm?format=webp&name=large",
        },
      ],
    });
    const manifest = parseMediaManifest(stored, wired);
    expect(manifest.assets.map((asset) => asset.url)).toEqual([
      wired,
      verge,
      "https://pbs.twimg.com/amplify_video_thumb/2109669234620186624/img/I0IcBVeH6IpRclrm?format=webp&name=large",
    ]);
    expect(primaryThumbnailUrl(manifest, wired)).toBe(wired);
  });

  it("keeps an imgur image when the story has nothing else", () => {
    const manifest = parseMediaManifest(
      JSON.stringify({ version: 1, assets: [{ type: "image", url: imgur }] }),
      imgur
    );
    expect(manifest.assets).toEqual([{ type: "image", url: imgur }]);
    expect(primaryThumbnailUrl(manifest, imgur)).toBe(imgur);
  });

  const ogCard = "https://marketbrief.example.com/og/story-card.png";
  const article = "https://example.com/story";
  const posterless = {
    type: "video" as const,
    url: "https://example.com/demo.mp4",
  };

  // The owner wants a real picture over the generic share card. An imgur
  // capture is still a photo of the story; the card is the headline as text.
  it("leads with an imgur image over a generated card", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: ogCard },
      { type: "image", url: imgur },
    ]);
    expect(manifest.assets).toEqual([{ type: "image", url: imgur }]);
    expect(primaryThumbnailUrl(manifest)).toBe(imgur);
  });

  // A posterless video gives Telegram, email and the story card no picture,
  // so it must not cost the story its only image.
  it("keeps the fallback image next to a video with no poster", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: imgur },
      posterless,
    ]);
    expect(manifest.assets).toEqual([
      posterless,
      { type: "image", url: imgur },
    ]);
    expect(primaryThumbnailUrl(manifest)).toBe(imgur);

    const withCard = buildMediaManifest([
      { type: "image", url: ogCard },
      posterless,
    ]);
    expect(withCard.assets).toEqual([
      posterless,
      { type: "image", url: ogCard },
    ]);
    expect(primaryThumbnailUrl(withCard)).toBe(ogCard);

    const both = buildMediaManifest([
      { type: "image", url: ogCard },
      { type: "image", url: imgur },
      posterless,
    ]);
    expect(both.assets).toEqual([posterless, { type: "image", url: imgur }]);
  });

  // The article URL is not story media. Removing it after the fallback rule
  // ran would drop imgur for an asset that is then removed too.
  it("keeps imgur when the only other image is the article URL", () => {
    const manifest = buildMediaManifest(
      [
        { type: "image", url: imgur },
        { type: "image", url: article },
      ],
      { articleUrls: [article] }
    );
    expect(manifest.assets).toEqual([{ type: "image", url: imgur }]);
    expect(primaryThumbnailUrl(manifest, undefined, article)).toBe(imgur);
  });

  it("matches the article URL after canonicalizing tracking params", () => {
    const tracked = "https://example.com/story.png?utm_source=feed";
    const manifest = buildMediaManifest(
      [
        { type: "image", url: tracked },
        { type: "image", url: wired },
      ],
      { articleUrls: [tracked] }
    );
    expect(manifest.assets).toEqual([{ type: "image", url: wired }]);
  });

  it("keeps a real image that only shares the page path plus an extension", () => {
    const avatar = "https://github.com/openai.png";
    const manifest = buildMediaManifest([{ type: "image", url: avatar }], {
      articleUrls: ["https://github.com/openai"],
    });
    expect(manifest.assets).toEqual([{ type: "image", url: avatar }]);
  });

  it("still drops resize and http variants of the article URL", () => {
    const manifest = buildMediaManifest(
      [
        { type: "image", url: "http://example.com/story?w=600" },
        { type: "image", url: wired },
      ],
      { articleUrls: ["https://example.com/story"] }
    );
    expect(manifest.assets).toEqual([{ type: "image", url: wired }]);
  });

  it("matches the imgur host, not lookalike hosts", () => {
    const lookalikes = [
      "https://notimgur.com/a.png",
      "https://imgur.com.example.net/a.png",
    ];
    const manifest = buildMediaManifest(
      [wired, ...lookalikes].map((url) => ({ type: "image" as const, url }))
    );
    expect(manifest.assets.map((asset) => asset.url)).toEqual([
      wired,
      ...lookalikes,
    ]);
  });
});

describe("media dedup identity", () => {
  const urls = (candidates: Array<{ type: "image" | "video"; url: string }>) =>
    buildMediaManifest(candidates).assets.map((a) => a.url);

  it("rewrites bare marketbrief story-media paths when canonicalizing stored rows", () => {
    expect(
      canonicalizeMediaUrl("https://static.marketbrief.now/story-media/9/ab12")
    ).toBe("https://static.marketbrief.now/story-media/9/ab12-large.jpg");
  });

  it("dedupes story-media shared by marketbrief and huggingnews", () => {
    expect(
      urls([
        {
          type: "image",
          url: "https://static.marketbrief.now/story-media/9/ab12",
        },
        {
          type: "image",
          url: "https://static.huggingnews.com/story-media/9/ab12",
        },
      ])
    ).toHaveLength(1);
  });

  it("dedupes a mirrored tweet photo against its pbs.twimg.com original", () => {
    const original =
      "https://pbs.twimg.com/media/HUr9XldXIAAPeX3?format=webp&name=large";
    const mirror =
      "https://static.marketbrief.now/story-media/2110778025629347999/HUr9XldXIAAPeX3-large.jpg";
    expect(
      urls([
        { type: "image", url: mirror },
        { type: "image", url: original },
        {
          type: "image",
          url: "https://static.huggingnews.com/story-media/2110778025629347999/HUr9XldXIAAPeX3-large.jpg",
        },
      ])
    ).toEqual([mirror]);
    expect(
      urls([
        { type: "image", url: mirror },
        {
          type: "image",
          url: "https://pbs.twimg.com/media/HUr9XldXIAAPeX4?format=jpg&name=large",
        },
      ])
    ).toHaveLength(2);
  });

  it("treats http and https of the same file as one asset", () => {
    expect(
      urls([
        { type: "image", url: "http://img.example/a/photo.jpg" },
        { type: "image", url: "https://img.example/a/photo.jpg" },
      ])
    ).toHaveLength(1);
    expect(
      urls([
        { type: "video", url: "http://cdn.example/clip.mp4" },
        { type: "video", url: "https://cdn.example/clip.mp4" },
      ])
    ).toHaveLength(1);
  });

  it("ignores tracking query parameters", () => {
    expect(
      urls([
        {
          type: "image",
          url: "https://img.example/p.jpg?utm_source=x&fbclid=1",
        },
        { type: "image", url: "https://img.example/p.jpg?ref=rss" },
        { type: "image", url: "https://img.example/p.jpg" },
      ])
    ).toHaveLength(1);
  });

  it("collapses WordPress size variants to the base file", () => {
    expect(
      urls([
        {
          type: "image",
          url: "https://site.example/wp-content/uploads/2030/10/hero-1024x576.jpg",
        },
        {
          type: "image",
          url: "https://site.example/wp-content/uploads/2030/10/hero-300x169.jpg",
        },
        {
          type: "image",
          url: "https://site.example/wp-content/uploads/2030/10/hero-scaled.jpg",
        },
        {
          type: "image",
          url: "https://site.example/wp-content/uploads/2030/10/hero.jpg",
        },
      ])
    ).toHaveLength(1);
  });

  it("collapses CDN resize parameters and Jetpack Photon proxies", () => {
    expect(
      urls([
        {
          type: "image",
          url: "https://cdn.example/p.jpg?w=1200&q=80&auto=format",
        },
        { type: "image", url: "https://cdn.example/p.jpg?width=300" },
        {
          type: "image",
          url: "https://i0.wp.com/cdn.example/p.jpg?resize=640,360",
        },
      ])
    ).toHaveLength(1);
  });

  it("keeps genuinely distinct files", () => {
    expect(
      urls([
        { type: "image", url: "https://img.example/hero-1.jpg" },
        { type: "image", url: "https://img.example/hero-2.jpg" },
        { type: "image", url: "https://img.example/hero-1024x576-b.jpg" },
        { type: "image", url: "https://other.example/hero-1.jpg" },
        { type: "image", url: "https://img.example/p.jpg?id=1" },
        { type: "image", url: "https://img.example/p.jpg?id=2" },
      ])
    ).toHaveLength(6);
  });

  it("drops an image that is a video poster", () => {
    const manifest = buildMediaManifest([
      { type: "image", url: "http://img.example/wp/poster-1024x576.jpg" },
      {
        type: "video",
        url: "https://cdn.example/v.mp4",
        poster_url: "https://img.example/wp/poster.jpg?utm_medium=x",
      },
    ]);
    expect(manifest.assets.map((a) => a.type)).toEqual(["video"]);
  });

  it("dedupes media merged from clustered duplicate items", () => {
    const a = buildMediaManifest([
      { type: "image", url: "https://a.example/wp/hero-1024x576.jpg" },
      { type: "video", url: "http://a.example/v/demo.mp4" },
    ]);
    const b = buildMediaManifest([
      { type: "image", url: "http://a.example/wp/hero.jpg?utm_source=feed" },
      { type: "video", url: "https://a.example/v/demo.mp4" },
      { type: "image", url: "https://b.example/other.jpg" },
    ]);
    const merged = buildMediaManifest([...a.assets, ...b.assets]).assets;
    expect(merged.map((x) => x.type).sort()).toEqual([
      "image",
      "image",
      "video",
    ]);
    expect(merged.filter((x) => x.url.includes("b.example"))).toHaveLength(1);
  });
});

describe("isGenericImageUrl avatars", () => {
  it("rejects Twitter profile images and banners", () => {
    expect(
      isGenericImageUrl(
        "https://pbs.twimg.com/profile_images/123/abc_400x400.jpg"
      )
    ).toBe(true);
    expect(
      isGenericImageUrl("https://pbs.twimg.com/profile_banners/123/1700000000")
    ).toBe(true);
  });

  it("rejects avatar directories before the filename", () => {
    expect(isGenericImageUrl("https://cdn.example/avatars/u/9f3a.jpg")).toBe(
      true
    );
    expect(isGenericImageUrl("https://cdn.example/a/avatar/9f3a.png")).toBe(
      true
    );
  });

  it("keeps real tweet media and card images", () => {
    expect(
      isGenericImageUrl(
        "https://pbs.twimg.com/media/HUbZ91pWoAAH9MC?format=jpg&name=large"
      )
    ).toBe(false);
    expect(
      isGenericImageUrl("https://pbs.twimg.com/card_img/123/abc?format=jpg")
    ).toBe(false);
  });
});

describe("memoized canonical forms", () => {
  // The identity map is keyed by type as well as URL: an image key strips the
  // extension and resize suffix, a video key keeps them, and a hit for one
  // type must never answer the other.
  it("keeps image and video identities apart for one URL", () => {
    const url = "https://cdn.example.com/media/clip-1024x576.jpg";
    const image = mediaIdentityKey("image", url);
    const video = mediaIdentityKey("video", url);
    expect(image).toBe("cdn.example.com/media/clip");
    expect(video).toBe("cdn.example.com/media/clip-1024x576.jpg");
    expect(mediaIdentityKey("image", url)).toBe(image);
    expect(mediaIdentityKey("video", url)).toBe(video);
  });

  it("answers a rejected URL the same way on a repeat", () => {
    const raw = "https://user:pw@example.com/a.jpg";
    expect(canonicalizeMediaUrl(raw)).toBeNull();
    expect(canonicalizeMediaUrl(raw)).toBeNull();
  });

  // A guard that dropped the length cap would let a flood of long submitted
  // URLs pin ~30 MB per isolate. Re-parsing is the only observable difference
  // between a stored and an unstored URL, so count URL constructions.
  describe("memo key length cap", () => {
    afterEach(() => vi.unstubAllGlobals());

    function countUrlParses(raw: string): number {
      const RealURL = URL;
      let parses = 0;
      vi.stubGlobal(
        "URL",
        class extends RealURL {
          constructor(...args: ConstructorParameters<typeof URL>) {
            super(...args);
            parses++;
          }
        }
      );
      canonicalizeMediaUrl(raw);
      canonicalizeMediaUrl(raw);
      return parses;
    }

    it("stores a short URL, so the repeat does not re-parse", () => {
      const raw = "https://cdn.example.com/memo-short-control.jpg";
      expect(countUrlParses(raw)).toBe(1);
    });

    it("answers a 600-character URL correctly without storing it", () => {
      const raw = `https://cdn.example.com/${"a".repeat(572)}.jpg`;
      expect(raw).toHaveLength(600);
      expect(canonicalizeMediaUrl(raw)).toBe(raw);
      expect(countUrlParses(raw)).toBe(2);
      expect(canonicalizeMediaUrl(raw)).toBe(raw);
    });
  });
});

describe("publicStoryMedia", () => {
  afterEach(() => vi.unstubAllGlobals());

  const article = "https://example.com/story";
  const twoImages = JSON.stringify([
    { type: "image", url: "https://img.example/one.jpg" },
    { type: "image", url: "https://img.example/two.jpg" },
  ]);

  it("matches the uncached derivation", () => {
    const video = JSON.stringify([
      {
        type: "video",
        url: "https://video.example/clip.mp4",
        poster_url: "https://img.example/poster.jpg",
      },
    ]);
    for (const raw of [twoImages, video, "", "not json"]) {
      const manifest = parseMediaManifest(
        raw,
        "https://img.example/legacy.jpg",
        article
      );
      const imageUrl = canonicalizeMediaImageUrl(
        primaryThumbnailUrl(manifest, "https://img.example/legacy.jpg", article)
      );
      expect(
        publicStoryMedia(raw, "https://img.example/legacy.jpg", article)
      ).toEqual({
        image_url: imageUrl,
        ...(boundedPublicManifest(manifest)
          ? { media_manifest: boundedPublicManifest(manifest) }
          : {}),
      });
    }
  });

  it("keys on the legacy image and article URL, not the manifest alone", () => {
    const a = publicStoryMedia("", "https://img.example/a.jpg", article);
    const b = publicStoryMedia("", "https://img.example/b.jpg", article);
    expect(a.image_url).toBe("https://img.example/a.jpg");
    expect(b.image_url).toBe("https://img.example/b.jpg");
    // The article URL is never a thumbnail, so it changes the result too.
    expect(
      publicStoryMedia("", "https://img.example/c.jpg", article).image_url
    ).toBe("https://img.example/c.jpg");
    expect(
      publicStoryMedia(
        "",
        "https://img.example/c.jpg",
        "https://img.example/c.jpg"
      ).image_url
    ).toBeNull();
  });

  it("hands out copies, so a caller's edit never reaches the next reader", () => {
    const first = publicStoryMedia(twoImages, null, article);
    first.media_manifest?.assets.splice(0, 1);
    first.image_url = "https://img.example/edited.jpg";
    const second = publicStoryMedia(twoImages, null, article);
    expect(second.image_url).toBe("https://img.example/one.jpg");
    expect(second.media_manifest?.assets).toHaveLength(2);
    second.media_manifest?.assets.splice(0, 1);
    if (second.media_manifest) second.media_manifest.assets[0].url = "x";
    const third = publicStoryMedia(twoImages, null, article);
    expect(third.media_manifest?.assets.map((a) => a.url)).toEqual([
      "https://img.example/one.jpg",
      "https://img.example/two.jpg",
    ]);
  });

  function countUrlParses(fn: () => void): number {
    const RealURL = URL;
    let parses = 0;
    vi.stubGlobal(
      "URL",
      class extends RealURL {
        constructor(...args: ConstructorParameters<typeof URL>) {
          super(...args);
          parses++;
        }
      }
    );
    fn();
    return parses;
  }

  it("does not re-derive a row it has seen", () => {
    const raw = JSON.stringify([
      { type: "image", url: "https://img.example/memo-control.jpg" },
    ]);
    publicStoryMedia(raw, null, article);
    expect(countUrlParses(() => publicStoryMedia(raw, null, article))).toBe(0);
  });

  it("answers a row past the key cap without storing it", () => {
    const raw = JSON.stringify([
      { type: "image", url: `https://img.example/${"a".repeat(8200)}.jpg` },
    ]);
    expect(publicStoryMedia(raw, null, article).image_url).toBeNull();
    publicStoryMedia(raw, null, article);
    expect(
      countUrlParses(() => publicStoryMedia(raw, null, article))
    ).toBeGreaterThan(0);
  });
});

describe("storyImageIssue", () => {
  // A logo or a thumbnail in a feed post looks broken; the post falls back
  // to its branded tile or the publisher preview instead.
  it("refuses a missing, tiny or logo picture and keeps a real one", () => {
    expect(storyImageIssue(null)).toBe("missing");
    expect(storyImageIssue("https://cdn.example/site-logo.png")).toBe(
      "generic"
    );
    expect(storyImageIssue("https://cdn.example/img/avatars/9.jpg")).toBe(
      "generic"
    );
    expect(storyImageIssue("https://cdn.example/photo-300x200.jpg")).toBe(
      "too_small"
    );
    expect(storyImageIssue("https://cdn.example/p.jpg?w=320&h=900")).toBe(
      "too_small"
    );
    expect(
      storyImageIssue("https://cdn.example/photo-1200x630.jpg")
    ).toBeNull();
  });

  it("never drops a picture only because its size is unknown", () => {
    expect(storyImageIssue("https://cdn.example/story.jpg")).toBeNull();
  });

  it("trusts the measured size over the URL, and the shorter side decides", () => {
    const url = "https://cdn.example/photo-1200x630.jpg";
    expect(storyImageIssue(url, { width: 1200, height: 399 })).toBe(
      "too_small"
    );
    expect(storyImageIssue(url, { width: 400, height: 400 })).toBeNull();
  });
});

describe("story images that were lost or shown broken", () => {
  // images.ft.com answers 400 without `source=next-article`.
  it("serves an FT picture with the source FT requires, also for stored rows", () => {
    const stripped =
      "https://images.ft.com/v3/image/raw/ftcms%3Aabc?fit=scale-down&width=700";
    const published = publicStoryMedia(null, stripped, "https://ft.com/a");
    expect(published.image_url).toContain("source=next-article");
    expect(canonicalizeMediaImageUrl(`${stripped}&source=next-article`)).toBe(
      published.image_url
    );
  });

  it("keeps the publisher's own FT source, and picks Nikkei's for its files", () => {
    const base = "https://images.ft.com/v3/image/raw/";
    expect(canonicalizeMediaImageUrl(`${base}x?source=other`)).toContain(
      "source=other"
    );
    expect(
      canonicalizeMediaImageUrl(`${base}cms-image-bucket-a.jpg`)
    ).toContain("source=nar-cms");
  });

  it("treats a publisher's own mark as no picture", () => {
    for (const url of [
      "http://www.techmeme.com/img/techmeme_sq328.png",
      "https://buttondown.com/static/images/icons/icon@400.png",
    ]) {
      expect(canonicalizeMediaImageUrl(url)).toBeNull();
    }
  });

  it("counts dpr when it reads the size from the URL", () => {
    expect(
      storyImageIssue("https://cdn.example/p.jpg?dpr=2&width=300")
    ).toBeNull();
    expect(storyImageIssue("https://cdn.example/p.jpg?width=300")).toBe(
      "too_small"
    );
  });
});
