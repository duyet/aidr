import { tagLogo } from "../lib/tag-logos";

/**
 * A 14px rounded logo before a tag, when the tag names a known lab, company or
 * product. The box is reserved up front so nothing shifts, the image loads
 * lazily, and a failed load hides it rather than showing a broken-image icon.
 * Other tags render nothing.
 */
export function TagLogo({ tag }: { tag: string }) {
  const src = tagLogo(tag);
  if (!src) return null;
  return (
    <span
      aria-hidden
      data-tag-logo={tag}
      className="mr-1 inline-block size-3.5 shrink-0 overflow-hidden rounded-[4px] bg-white align-[-2px] ring-1 ring-black/10"
    >
      <img
        src={src}
        alt=""
        width={14}
        height={14}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="size-full object-contain p-px"
        onError={(event) => {
          event.currentTarget.style.visibility = "hidden";
        }}
      />
    </span>
  );
}
