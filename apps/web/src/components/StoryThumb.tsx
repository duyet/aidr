import { Maximize2, X } from "lucide-react";
import { type ReactElement, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { track } from "../lib/analytics/track";
import { withLang } from "../lib/locale-url";
import {
  pictureFailed,
  resizeCdnImageUrl,
  thumbRouteUrl,
} from "../lib/tldr-images";
import type { Lang } from "../lib/types";
import {
  STORY_DIALOG_CLOSE_BUTTON_CLASS,
  STORY_DIALOG_LIGHTBOX_IMAGE_CLASS,
  STORY_DIALOG_LIGHTBOX_OVERLAY_CLASS,
  STORY_DIALOG_LIGHTBOX_PANEL_CLASS,
} from "./story-dialog/layout";
import { useDialogLifecycle } from "./story-dialog/use-dialog-lifecycle";

export const STORY_THUMB_PLACEHOLDER = "/favicon.svg";

export function ThumbLightbox({
  src,
  onClose,
}: {
  src: string;
  onClose: () => void;
}): ReactElement {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useDialogLifecycle(onClose, overlayRef);

  const overlay = (
    <div ref={overlayRef} className={STORY_DIALOG_LIGHTBOX_OVERLAY_CLASS}>
      <button
        type="button"
        className="absolute inset-0 bg-black/70"
        tabIndex={-1}
        aria-label="Close"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Image"
        tabIndex={-1}
        className={STORY_DIALOG_LIGHTBOX_PANEL_CLASS}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className={`${STORY_DIALOG_CLOSE_BUTTON_CLASS} absolute -top-3 -right-3 z-[1] border border-border bg-background text-foreground shadow`}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        <img src={src} alt="" className={STORY_DIALOG_LIGHTBOX_IMAGE_CLASS} />
      </div>
    </div>
  );
  return createPortal(overlay, document.body);
}

export function storyOgThumbUrl(
  itemId: string | undefined,
  lang: Lang | undefined
): string | null {
  if (!itemId) return null;
  return withLang(`/api/og/${itemId}.png`, lang === "en" ? "en" : "vi");
}

function StoryThumbTile({ row }: { row: boolean }): ReactElement {
  return (
    <span
      aria-hidden
      className={
        row
          ? "flex size-(--thumb-size) shrink-0 select-none items-center justify-center rounded-md bg-brand-soft text-foreground dark:text-brand"
          : "flex size-[2lh] min-h-[2lh] min-w-[2lh] shrink-0 select-none items-center justify-center self-stretch rounded-xl border border-border/80 bg-brand-soft text-foreground dark:text-brand"
      }
    >
      <span className="font-serif text-3xl leading-none">;</span>
    </span>
  );
}

export function StoryThumb({
  src,
  alt = "",
  priority = false,
  itemId,
  thumbItemId = itemId,
  lang,
  variant = "feed",
}: {
  src?: string | null;
  alt?: string;
  priority?: boolean;
  itemId?: string;
  thumbItemId?: string;
  lang?: Lang;
  variant?: "feed" | "card" | "row";
}): ReactElement {
  const [failedSrcs, setFailedSrcs] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [open, setOpen] = useState(false);
  const labelId = useId();
  const url = resizeCdnImageUrl(src, variant === "card" ? "card" : "thumb");
  const resized =
    variant !== "card" && url ? thumbRouteUrl(thumbItemId, src) : null;
  const remote =
    [resized, url].find(
      (candidate) => candidate && !failedSrcs.has(candidate)
    ) ?? null;
  const og = variant === "card" ? storyOgThumbUrl(itemId, lang) : null;
  const ogSrc = og && !failedSrcs.has(og) ? og : null;
  const showSrc = remote ?? ogSrc ?? STORY_THUMB_PLACEHOLDER;
  const zoomSrc = remote ? (resizeCdnImageUrl(src, "full") ?? remote) : ogSrc;

  const loading = priority ? "eager" : "lazy";

  const tiled = variant !== "card" && !remote;
  const zoomTarget = tiled ? storyOgThumbUrl(itemId, lang) : zoomSrc;

  const imgClass =
    variant === "row"
      ? "size-(--thumb-size) shrink-0 rounded-md bg-muted object-cover"
      : variant === "card"
        ? "max-h-56 w-full rounded-3xl border border-border object-cover transition-transform duration-200 motion-reduce:transform-none motion-reduce:transition-none group-hover:scale-[1.04] group-focus-visible:scale-[1.04]"
        : "size-[2lh] min-h-[2lh] min-w-[2lh] shrink-0 self-stretch overflow-hidden rounded-xl border border-border/80 bg-muted object-cover transition-transform duration-200 motion-reduce:transform-none motion-reduce:transition-none group-hover:scale-[1.08] group-focus-visible:scale-[1.08]";

  const markFailed = () =>
    setFailedSrcs((current) =>
      current.has(showSrc) ? current : new Set(current).add(showSrc)
    );

  const img = (
    <img
      ref={(el) => {
        if (showSrc !== STORY_THUMB_PLACEHOLDER && pictureFailed(el)) {
          markFailed();
        }
      }}
      src={showSrc}
      alt={alt}
      width={variant === "card" ? 640 : variant === "row" ? 52 : 48}
      height={variant === "card" ? 192 : variant === "row" ? 52 : 48}
      loading={loading}
      fetchPriority="low"
      decoding="async"
      referrerPolicy="no-referrer"
      aria-hidden={alt || zoomSrc ? undefined : true}
      onError={(event) => {
        if (showSrc !== STORY_THUMB_PLACEHOLDER) {
          markFailed();
          return;
        }
        event.currentTarget.style.visibility = "hidden";
      }}
      className={imgClass}
    />
  );

  const visual = tiled ? <StoryThumbTile row={variant === "row"} /> : img;

  if (variant === "row") return visual;
  if (!zoomTarget) return visual;

  return (
    <>
      <button
        type="button"
        id={labelId}
        aria-label="Zoom image"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
          track("media_open", {
            media: "thumb",
            ...(itemId ? { item_id: itemId } : {}),
          });
        }}
        className={
          variant === "card"
            ? "group relative block w-full cursor-zoom-in overflow-hidden rounded-3xl p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            : "group relative shrink-0 cursor-zoom-in overflow-hidden rounded-xl p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        }
      >
        {visual}
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition duration-200 motion-reduce:transition-none group-hover:bg-black/40 group-hover:opacity-100 group-focus-visible:bg-black/40 group-focus-visible:opacity-100"
          aria-hidden
        >
          <Maximize2
            className={
              variant === "card"
                ? "h-7 w-7 text-white drop-shadow"
                : "h-3.5 w-3.5 text-white drop-shadow"
            }
          />
        </span>
      </button>
      {open && (
        <ThumbLightbox
          src={zoomTarget}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
