import { useId, useState } from "react";
import {
  MAX_MEDIA_ASSETS,
  type MediaManifest,
  mediaIdentityKey,
  withoutFallbackImages,
} from "../../../worker/media.js";
import { track } from "../../lib/analytics/track";
import { publisherHost } from "../../lib/publisher-host";
import { resizeCdnImageUrl } from "../../lib/tldr-images";
import type { Lang } from "../../lib/types";
import { STORY_THUMB_PLACEHOLDER } from "../StoryThumb";
import { ImageZoom } from "./ImageZoom";

export type VisibleMediaAsset =
  | { kind: "image"; key: string; url: string; index: number }
  | {
      kind: "video";
      key: string;
      url: string;
      poster: string | null;
      index: number;
    };

function gatedPoster(poster: unknown): string | null {
  if (typeof poster !== "string" || !poster) return null;
  return mediaIdentityKey("image", poster) ? poster : null;
}

export function visibleMediaAssets(
  manifest: MediaManifest | null | undefined
): VisibleMediaAsset[] {
  const visible: VisibleMediaAsset[] = [];
  const seen = new Set<string>();
  const assets = Array.isArray(manifest?.assets)
    ? withoutFallbackImages(
        manifest.assets.filter(
          (asset) => asset && typeof asset.url === "string"
        )
      )
    : [];
  const posterKeys = new Set<string>();
  for (const asset of assets) {
    if (asset?.type !== "video") continue;
    const poster = gatedPoster(asset.poster_url);
    const key = poster ? mediaIdentityKey("image", poster) : null;
    if (key) posterKeys.add(key);
  }
  for (const asset of assets) {
    if (visible.length >= MAX_MEDIA_ASSETS) break;
    if (!asset || (asset.type !== "image" && asset.type !== "video")) continue;
    if (typeof asset.url !== "string") continue;
    const identity = mediaIdentityKey(asset.type, asset.url);
    if (!identity) continue;
    if (asset.type === "image" && posterKeys.has(identity)) continue;
    const key = `${asset.type}:${identity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const index = visible.length + 1;
    visible.push(
      asset.type === "video"
        ? {
            kind: "video",
            key,
            url: asset.url,
            poster: gatedPoster(asset.poster_url),
            index,
          }
        : { kind: "image", key, url: asset.url, index }
    );
  }
  return visible;
}

const FRAME_WIDTH = 640;
const FRAME_HEIGHT = 360;
const FRAME_CLASS = "aspect-[16/9] w-full rounded-xl bg-muted object-cover";

export const MEDIA_COPY = {
  en: {
    group: "Story media",
    imageAlt: (index: number, total: number, host: string | null) =>
      `Story image ${index} of ${total}${host ? ` from ${host}` : ""}`,
    videoLabel: (index: number, total: number, host: string | null) =>
      `Story video ${index} of ${total}${host ? ` from ${host}` : ""}`,
    zoom: (index: number, total: number) => `Zoom image ${index} of ${total}`,
    videoFallback: "This browser cannot play this video.",
    videoLink: "Open the video file",
    videoUnavailable: "This video is unavailable.",
  },
  vi: {
    group: "Hình ảnh và video của bài viết",
    imageAlt: (index: number, total: number, host: string | null) =>
      `Hình ${index} trên ${total} của bài viết${host ? ` từ ${host}` : ""}`,
    videoLabel: (index: number, total: number, host: string | null) =>
      `Video ${index} trên ${total} của bài viết${host ? ` từ ${host}` : ""}`,
    zoom: (index: number, total: number) =>
      `Phóng to hình ${index} trên ${total}`,
    videoFallback: "Trình duyệt này không phát được video.",
    videoLink: "Mở tệp video",
    videoUnavailable: "Video này không khả dụng.",
  },
} as const;

export function MediaImage({
  asset,
  alt,
  label,
  itemId,
  solo,
}: {
  asset: Extract<VisibleMediaAsset, { kind: "image" }>;
  alt: string;
  label: string;
  itemId?: string;
  solo: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  if (failed && !solo) return null;
  if (failed) {
    return (
      <img
        src={STORY_THUMB_PLACEHOLDER}
        alt=""
        aria-hidden="true"
        width={FRAME_WIDTH}
        height={FRAME_HEIGHT}
        decoding="async"
        className={FRAME_CLASS}
      />
    );
  }

  const img = (
    <img
      src={asset.url}
      alt={alt}
      width={FRAME_WIDTH}
      height={FRAME_HEIGHT}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${FRAME_CLASS} transition-transform duration-200 motion-reduce:transition-none group-focus-visible:scale-[1.02] motion-reduce:transform-none`}
    />
  );

  return (
    <>
      <button
        type="button"
        aria-label={label}
        onClick={(event) => {
          event.preventDefault();
          setOpen(true);
          track("media_open", {
            media: "image",
            index: asset.index,
            ...(itemId ? { item_id: itemId } : {}),
          });
        }}
        className="group block w-full cursor-zoom-in overflow-hidden rounded-xl border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {img}
      </button>
      {open && <ImageZoom src={asset.url} onClose={() => setOpen(false)} />}
    </>
  );
}

export function MediaVideo({
  asset,
  label,
  lang,
  total,
  itemId,
}: {
  asset: Extract<VisibleMediaAsset, { kind: "video" }>;
  label: string;
  lang: Lang;
  total: number;
  itemId?: string;
}) {
  const [failed, setFailed] = useState(false);
  const copy = MEDIA_COPY[lang];
  const trackOpen = () =>
    track("media_open", {
      media: "video",
      index: asset.index,
      ...(itemId ? { item_id: itemId } : {}),
    });

  if (failed) {
    return (
      <div
        className={`${FRAME_CLASS} flex flex-col items-center justify-center gap-1 p-2 text-center`}
      >
        {asset.poster ? (
          <img
            src={asset.poster}
            alt=""
            aria-hidden="true"
            width={FRAME_WIDTH}
            height={FRAME_HEIGHT}
            decoding="async"
            className="h-full w-full rounded-lg object-cover"
          />
        ) : (
          <span className="text-[calc(10px*var(--reader-font-size,1))] leading-tight text-muted-foreground">
            {copy.videoUnavailable}
          </span>
        )}
        <a
          href={asset.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={trackOpen}
          className="text-[calc(10px*var(--reader-font-size,1))] font-medium text-accent underline underline-offset-2"
        >
          {copy.videoLink}
        </a>
      </div>
    );
  }

  return (
    <video
      src={asset.url}
      {...(asset.poster ? { poster: asset.poster } : {})}
      controls
      preload="none"
      muted
      playsInline
      width={FRAME_WIDTH}
      height={FRAME_HEIGHT}
      aria-label={label}
      onError={() => setFailed(true)}
      className={`${FRAME_CLASS} motion-reduce:transition-none`}
    >
      <p className="p-2 text-[calc(10px*var(--reader-font-size,1))] text-muted-foreground">
        {copy.videoFallback}{" "}
        <a
          href={asset.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={trackOpen}
          className="font-medium text-accent underline underline-offset-2"
        >
          {copy.videoLink}
        </a>{" "}
        ({asset.index}/{total})
      </p>
    </video>
  );
}

export function MediaGallery({
  manifest,
  fallbackImageUrl,
  articleUrl,
  lang,
  itemId,
}: {
  manifest?: MediaManifest;
  fallbackImageUrl?: string | null;
  articleUrl?: string | null;
  lang: Lang;
  itemId?: string;
}) {
  const headingId = useId();
  const assets = visibleMediaAssets(manifest);
  const copy = MEDIA_COPY[lang];
  const host = publisherHost(articleUrl);

  if (assets.length === 0) {
    const url = resizeCdnImageUrl(fallbackImageUrl, "card");
    return url ? (
      <MediaImage
        asset={{ kind: "image", key: "legacy", url, index: 1 }}
        alt={copy.imageAlt(1, 1, host)}
        label={copy.zoom(1, 1)}
        itemId={itemId}
        solo
      />
    ) : null;
  }

  const total = assets.length;

  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h2
        id={headingId}
        className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
      >
        {copy.group}
      </h2>
      {assets.map((asset) =>
        asset.kind === "image" ? (
          <MediaImage
            key={asset.key}
            asset={asset}
            alt={copy.imageAlt(asset.index, total, host)}
            label={copy.zoom(asset.index, total)}
            itemId={itemId}
            solo={total === 1}
          />
        ) : (
          <MediaVideo
            key={asset.key}
            asset={asset}
            label={copy.videoLabel(asset.index, total, host)}
            lang={lang}
            total={total}
            itemId={itemId}
          />
        )
      )}
    </section>
  );
}
