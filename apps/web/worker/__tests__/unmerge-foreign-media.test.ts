import { describe, expect, it } from "vitest";
import {
  carriedMedia,
  type MediaCheckRow,
  reportForeignMedia,
} from "../unmerge/foreign-media.js";

const manifest = (...urls: string[]) =>
  JSON.stringify({
    version: 1,
    assets: urls.map((url) => ({ type: "image", url })),
  });

function row(id: string, extra: Partial<MediaCheckRow>): MediaCheckRow {
  return {
    id,
    source_id: "huggingnews",
    url: `https://huggingnews.com/ai/${id}-slug`,
    title: "story",
    image_url: null,
    media_manifest: null,
    ...extra,
  };
}

const canonical = row("c1", {
  source_id: "hn",
  url: "https://news.example.com/shopping-prices",
  title:
    "Study: Claude, ChatGPT Offer Different Shopping Prices Based on Wealth",
  media_manifest: manifest(
    "https://huggingnews.com/og/anjney-midha-gpu-nodes.png"
  ),
});
const foreign = row("m1", {
  url: "https://huggingnews.com/ai/anjney-midha-gpu-nodes",
  title: "Anjney Midha Launches B300 GPU Nodes for Gov and Edu",
});

describe("carriedMedia", () => {
  it("flags another story's share card that leads the canonical", () => {
    expect(carriedMedia(canonical, [foreign])).toEqual([
      {
        canonicalId: "c1",
        mergedId: "m1",
        bucket: "shared-0-1",
        via: "share-card",
        leads: true,
      },
    ]);
  });

  it("does not count the canonical's own share card as carried", () => {
    const own = row("c2", {
      url: "https://huggingnews.com/ai/anjney-midha-gpu-nodes",
      title: foreign.title,
      media_manifest: canonical.media_manifest,
    });
    expect(carriedMedia(own, [foreign])).toEqual([]);
  });

  it("buckets a correct twin as near-duplicate, so it is not a lead symptom", () => {
    const twin = row("m2", {
      url: "https://marketbrief.now/ai/anjney-midha-gpu-nodes",
      title: "Anjney Midha Launches B300 GPU Nodes",
    });
    const story = row("c3", {
      source_id: "hn",
      url: "https://x.example.com/a",
      title: "Anjney Midha Launches $4 B300 GPU Nodes for Gov and Edu",
      media_manifest: canonical.media_manifest,
    });
    const [pair] = carriedMedia(story, [twin]);
    expect(pair.bucket).toBe("near-duplicate");
    expect(
      reportForeignMedia([story], new Map([["c3", [twin]]]))
    ).toMatchObject({ leadingCanonicals: [] });
  });

  it("matches a member's image_url and reports a non-leading asset", () => {
    const story = row("c4", {
      source_id: "hn",
      url: "https://x.example.com/b",
      title: "Pop OS bans AI generated code",
      media_manifest: manifest(
        "https://cdn.example.com/own.jpg",
        "https://cdn.example.com/amazon.jpg"
      ),
    });
    const loser = row("m3", {
      source_id: "techcrunch-ai",
      url: "https://techcrunch.com/amazon-nda",
      title: "Amazon responds to data center backlash",
      image_url: "https://cdn.example.com/amazon.jpg",
    });
    expect(carriedMedia(story, [loser])).toMatchObject([
      { via: "image", bucket: "shared-0-1", leads: false },
    ]);
  });
});

describe("reportForeignMedia", () => {
  it("counts pairs and canonicals per bucket and lists leading ones", () => {
    const report = reportForeignMedia(
      [canonical],
      new Map([["c1", [foreign]]])
    );
    expect(report).toEqual({
      pairs: { "near-duplicate": 0, "shared-2+": 0, "shared-0-1": 1 },
      canonicals: { "near-duplicate": 0, "shared-2+": 0, "shared-0-1": 1 },
      leadingCanonicals: ["c1"],
      leadingShared2Plus: 0,
    });
  });
});
