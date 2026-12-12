import { useState } from "react";
import { resizeCdnImageUrl } from "../../lib/tldr-images";
import type { Lang } from "../../lib/types";
import { storyOgThumbUrl } from "../StoryThumb";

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
  priority?: boolean;
  className: string;
}) {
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
