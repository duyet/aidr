import { useState } from "react";
import { resizeCdnImageUrl } from "../../lib/tldr-images";
import type { Lang } from "../../lib/types";
import { storyOgThumbUrl } from "../StoryThumb";

/**
 * A story picture for the card grid: the publisher image sized for a card,
 * then the first-party story card, then the brand tile. It is a plain image,
 * not a zoom button, because the whole card is the link.
 */
export function CardImage({
  src,
  itemId,
  lang,
  priority = false,
  className,
}: {
  src: string | null;
  itemId: string;
  lang: Lang;
  /** The first picture or two on the page load eagerly; the rest are lazy. */
  priority?: boolean;
  className: string;
}) {
  // Keep every URL that already failed so an earlier one never comes back.
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const shown = [resizeCdnImageUrl(src, "card"), storyOgThumbUrl(itemId, lang)]
    .filter((url): url is string => Boolean(url))
    .find((url) => !failed.has(url));

  if (!shown) {
    return (
      <span
        aria-hidden
        className={`${className} flex select-none items-center justify-center bg-brand-soft text-foreground dark:text-brand`}
      >
        <span className="font-serif text-5xl leading-none">;</span>
      </span>
    );
  }
  return (
    <img
      src={shown}
      alt=""
      loading={priority ? "eager" : "lazy"}
      fetchPriority="low"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed((current) => new Set(current).add(shown))}
      className={`${className} bg-muted object-cover`}
    />
  );
}
