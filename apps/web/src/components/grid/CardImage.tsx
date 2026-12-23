import { useState } from "react";
import { resizeCdnImageUrl } from "../../lib/tldr-images";
import { topicStyle } from "../../lib/topic";
import { CategoryIcon } from "../CategoryIcon";

export function CardImage({
  src,
  category,
  priority = false,
  className,
}: {
  src: string | null;
  category: string | null;
  priority?: boolean;
  className: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const shown = resizeCdnImageUrl(src, "card");

  if (!shown || shown === failed) {
    return (
      <span
        aria-hidden
        style={topicStyle(category)}
        className={`${className} ${category ? "paper-tile" : "bg-muted"} flex select-none items-center justify-center [&_svg]:size-7`}
      >
        <CategoryIcon name={category ?? ""} />
      </span>
    );
  }
  return (
    <img
      // A picture can fail before React listens for the error.
      ref={(el) => {
        if (el?.complete && el.naturalWidth === 0) setFailed(shown);
      }}
      src={shown}
      alt=""
      loading={priority ? "eager" : "lazy"}
      fetchPriority="low"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(shown)}
      className={`${className} bg-muted object-cover`}
    />
  );
}
