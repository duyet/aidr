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
        className={`${className} ${category ? "paper-tile" : "bg-muted"} flex select-none items-center justify-center [&>svg]:h-auto [&>svg]:w-[14%] [&>svg]:min-w-6`}
      >
        <CategoryIcon name={category ?? ""} />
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
      onError={() => setFailed(shown)}
      className={`${className} bg-muted object-cover`}
    />
  );
}
