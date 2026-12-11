/**
 * Media rating keeps a story's lightbox to pictures and clips of the story.
 * Every URL here is one the live feed served between 2026-10-15 and 12-11.
 */
import { describe, expect, it } from "vitest";
import { buildMediaManifest, parseMediaMetadata } from "../media.js";
import {
  isRelevantMedia,
  isSiteShareCard,
  MEDIA_RELEVANCE_THRESHOLD,
  rateImageUrl,
  rateVideoUrl,
} from "../media-rating.js";

const keepsImage = (url: string, article?: string) =>
  isRelevantMedia(rateImageUrl(url, { articleUrls: [article] }));

describe("rateImageUrl: not story media", () => {
  it.each([
    // The author box under a marktechpost and an NVIDIA blog post.
    "https://www.marktechpost.com/wp-content/uploads/2019/06/Screen-Shot-2021-09-14-at-9.02.24-AM-96x96.png",
    "https://blogs.nvidia.com/wp-content/uploads/2020/04/Akhil-Docca-new-96x96.jpg",
    // TechCrunch bylines, sized in the query.
    "https://techcrunch.com/wp-content/uploads/2026/02/TIm.jpg?w=150",
    "https://techcrunch.com/wp-content/uploads/2024/06/tim-de-chant-headshot-2022.jpg?w=123",
    // The Decoder's author portrait, 35 stories in the sample.
    "https://the-decoder.com/wp-content/uploads/2026/08/Manuel-Uth-Portrait-375x375.png",
    // A newsletter's square mark.
    "https://substack-post-media.s3.amazonaws.com/public/images/d6d17996-2bef-40a4-abe3-be72a0e8a227_258x258.png",
    "https://secure.gravatar.com/blavatar/bd4bda4207561b6998f10dec44b570f04ff4072b20f89162d525b186dfca3e49?s=200",
  ])("drops an author or site avatar: %s", (url) => {
    expect(keepsImage(url)).toBe(false);
  });

  it.each([
    "https://www.businessinsider.com/public/assets/logos/structured-data.png",
    "https://sfstandard.com/images/logo/square.png",
    "https://bookface-images.s3.amazonaws.com/logos/85f165bf52e787a3301c4f5c5600c4e10c9f0063.png",
    "https://unpkg.com/lucide-static@0.483.0/icons/circle-help.svg",
  ])("drops a file from a logo or icon directory: %s", (url) => {
    expect(rateImageUrl(url).reasons).toEqual(["logo_directory"]);
  });

  it("drops an image named after the site it is on", () => {
    expect(
      rateImageUrl(
        "https://blog.google/static/blogv2/images/google-1000x1000.png"
      ).reasons
    ).toEqual(["site_mark"]);
    expect(
      rateImageUrl(
        "https://deepsense.ai/wp-content/uploads/2024/10/deepsenseai.svg"
      ).reasons
    ).toEqual(["site_mark"]);
  });

  it("uses the story's page to name the site when the image is on a CDN", () => {
    const logo = "https://uploads.guim.co.uk/2018/01/31/TheGuardian_AMP.png";
    expect(
      keepsImage(logo, "https://www.theguardian.com/technology/2026/dec/04/x")
    ).toBe(false);
    // Without the page nothing says whose mark it is, so it is not guessed.
    expect(keepsImage(logo)).toBe(true);
  });

  it("drops the site's default share image", () => {
    expect(
      rateImageUrl(
        "https://mlr.cdn-apple.com/media/Home_1200x630_48225d82e9.png"
      ).reasons
    ).toEqual(["site_default_name"]);
  });

  it("drops trackers and ad pixels by host", () => {
    expect(keepsImage("https://pixel.wp.com/g.gif?v=ext&blog=1")).toBe(false);
    expect(
      keepsImage("https://ad.doubleclick.net/ddm/ad/N1234/B5678;sz=1x1")
    ).toBe(false);
  });
});

describe("rateImageUrl: story media stays", () => {
  it.each([
    // genk.vn names every lead image avatar<timestamp>.
    "https://genk.mediacdn.vn/thumb_w/1200/139269124445442048/2026/12/10/avatar1796861626757-17968616271421945303791.jpg",
    // A profile of a person, and a portrait as the lead image.
    "https://static01.nyt.com/images/2026/10/29/business/00biz-amodei-profile/00biz-amodei-profile-facebookJumbo.png",
    "https://blogs.nvidia.com/wp-content/uploads/2026/11/Chris-Alexiuk_portrait-842x450.png",
    // WSJ lead images have no file name of their own.
    "https://images.wsj.net/im-36282815/social",
    "https://spectrum.ieee.org/media-library/image.jpg?id=68770548&width=1200&height=600",
    // A story's own share art carries the story's words.
    "https://storage.googleapis.com/gweb-uniblog-publish-prod/images/gemini_carbon_102726_social_share.width-1300.png",
    // A post's card under the post's directory.
    "https://metr.org/assets/images/ai-rd-acceleration-assessment/home-card.png",
    // A 300 px square news photo of the founder on stage.
    "https://www.freightwaves.com/wp-content/uploads/2026/12/01/Harish_Augment.jpeg?crop=1&h=300&w=300",
    // An aspect name is not a size.
    "https://example.com/wp-content/uploads/2026/12/launch-film_16x9.jpg",
    "https://pbs.twimg.com/media/HZK454nbgAAXWgv?format=webp&name=large",
    "https://arxiv.org/html/2610.26866v1/x1.png",
  ])("keeps %s", (url) => {
    expect(rateImageUrl(url).score).toBeGreaterThanOrEqual(
      MEDIA_RELEVANCE_THRESHOLD
    );
  });

  it("rates a small or person-named picture below a clean one", () => {
    const clean = rateImageUrl("https://techcrunch.com/a/launch.jpg?w=1024");
    const small = rateImageUrl("https://techcrunch.com/a/launch.jpg?w=300");
    const person = rateImageUrl("https://techcrunch.com/a/ceo-headshot.jpg");
    expect(small.score).toBeLessThan(clean.score);
    expect(person.score).toBeLessThan(clean.score);
    expect(isRelevantMedia(small)).toBe(true);
    expect(isRelevantMedia(person)).toBe(true);
  });
});

describe("rateVideoUrl", () => {
  it.each([
    "https://cdn-uploads.huggingface.co/production/uploads/64a627232944e255ef574dda/iJxNYjxr7IAn0jbG5qtN4.mp4",
    "https://prod.vodvideo.cbsnews.com/cbsnews/vr/hls/4909479_hls/master.m3u8",
    "https://volume.vox-cdn.com/embed/9054bc34d?autoplay=false&placement=article&player_type=youtube",
    "https://www.youtube.com/watch?v=5RMQVtk-ayE",
    "https://www.cbsnews.com/video/the-risks-of-trusting-personal-ai-agents-with-your-money-data/?embed=1",
  ])("keeps a video file or a known player: %s", (url) => {
    expect(isRelevantMedia(rateVideoUrl(url))).toBe(true);
  });

  it.each([
    // A page listed its data files and its PDF as video sources.
    "https://openrouter.ai/state-of-ai-2026.json",
    "https://openrouter.ai/state-of-ai/2026/llms.txt",
    "https://protocolis.co/paper/Solid-State_Web_Execution_Boudakian_2026.pdf?v=20261122",
    "https://hexagonmath.org/pdf/2610.00577v1",
    // A "recommended videos" player on a news page.
    "https://large-cdn.ex.co/transformations-account/production/99589e92/9d396cd4.mp4",
  ])("drops what is not a clip of the story: %s", (url) => {
    expect(isRelevantMedia(rateVideoUrl(url))).toBe(false);
  });
});

describe("isSiteShareCard", () => {
  it.each([
    "https://carry.md/og.png",
    "https://zmievsa.org/static/social-card.png?v=a51d6c5a9c0070f0",
    "https://qichat.ai/brand/qichat-og.png",
    "https://nvidianews.nvidia.com/media/sites/219/images/social-image.jpg",
  ])("is the site's own card: %s", (url) => {
    expect(isSiteShareCard(url)).toBe(true);
  });

  it.each([
    "https://images.wsj.net/im-36282815/social",
    "https://storage.googleapis.com/gweb-developer-goog-blog-assets/images/adk-kotlin-2-0-social-share-final.2e16d0ba.fill-1200x600.png",
    "https://techcrunch.com/wp-content/uploads/2026/12/anything-ai.jpg",
  ])("is not one: %s", (url) => {
    expect(isSiteShareCard(url)).toBe(false);
  });
});

describe("buildMediaManifest with ratings", () => {
  const lead =
    "https://the-decoder.com/wp-content/uploads/2026/12/gpt_aisi.png";
  const portrait =
    "https://the-decoder.com/wp-content/uploads/2026/08/Manuel-Uth-Portrait-375x375.png";

  it("keeps the lead image and drops the author portrait beside it", () => {
    expect(
      buildMediaManifest([
        { type: "image", url: lead },
        { type: "image", url: portrait },
      ]).assets
    ).toEqual([{ type: "image", url: lead }]);
  });

  it("gives a story with only irrelevant media none, and invents nothing", () => {
    expect(
      buildMediaManifest([
        { type: "image", url: portrait },
        { type: "video", url: "https://openrouter.ai/state-of-ai-2026.json" },
      ]).assets
    ).toEqual([]);
  });

  it("orders by score, so a low-rated picture never leads a clean one", () => {
    const small = "https://techcrunch.com/a/chart.jpg?w=300";
    const manifest = buildMediaManifest([
      { type: "image", url: small, priority: 1 },
      { type: "image", url: lead, priority: 50 },
    ]);
    expect(manifest.assets.map((asset) => asset.url)).toEqual([lead, small]);
  });

  it("keeps a video and takes away a poster that is the site default", () => {
    expect(
      buildMediaManifest([
        {
          type: "video",
          url: "https://mlr.cdn-apple.com/video/faster_retrieval_fig_2_ad00d395a7.mp4",
          poster_url:
            "https://mlr.cdn-apple.com/media/Home_1200x630_48225d82e9.png",
        },
      ]).assets
    ).toEqual([
      {
        type: "video",
        url: "https://mlr.cdn-apple.com/video/faster_retrieval_fig_2_ad00d395a7.mp4",
      },
    ]);
  });

  it("shows a site card only when the story has no picture of its own", () => {
    const card = "https://carry.md/og.png";
    expect(buildMediaManifest([{ type: "image", url: card }]).assets).toEqual([
      { type: "image", url: card },
    ]);
    expect(
      buildMediaManifest([
        { type: "image", url: card },
        { type: "image", url: lead },
      ]).assets
    ).toEqual([{ type: "image", url: lead }]);
  });

  it("treats a drawn GitHub or Hugging Face card as a fallback too", () => {
    const github =
      "https://opengraph.githubassets.com/e5e223991f7b1c69ef617ae97d0cd4567d744b64768b0809aeb6a288b92bd1df/openai/math";
    const repoPicture =
      "https://repository-images.githubusercontent.com/349134426/ad5d8e71-d4a8-496c-a54b-c4c0042eb88b";
    expect(
      buildMediaManifest([
        { type: "image", url: github },
        { type: "image", url: repoPicture },
      ]).assets
    ).toEqual([{ type: "image", url: repoPicture }]);
  });

  it("counts one WordPress player file once", () => {
    const file =
      "https://blogs.nvidia.com/wp-content/uploads/2026/12/UT_Virtual-Nurses.mp4";
    expect(
      buildMediaManifest([
        { type: "video", url: `${file}?_=1` },
        { type: "video", url: file },
      ]).assets
    ).toHaveLength(1);
  });
});

describe("parseMediaMetadata", () => {
  it("does not collect the author's or publisher's picture from JSON-LD", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@type": "NewsArticle",
      image: "https://example.com/uploads/launch-photo.jpg",
      author: {
        "@type": "Person",
        image: {
          "@type": "ImageObject",
          url: "https://example.com/uploads/jane.jpg",
        },
      },
      publisher: {
        "@type": "Organization",
        logo: {
          "@type": "ImageObject",
          url: "https://example.com/uploads/masthead.png",
        },
      },
    })}</script>`;
    expect(parseMediaMetadata(html).map((candidate) => candidate.url)).toEqual([
      "https://example.com/uploads/launch-photo.jpg",
    ]);
  });
});
