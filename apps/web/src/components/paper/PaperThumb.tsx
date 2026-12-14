import { type CSSProperties, useEffect, useRef, useState } from "react";
import { paperInitials, paperTileColor } from "../../lib/paper-thumb";

/**
 * A paper's picture in a 16:9 frame, decorative (the title is next to it, so
 * it has no alt text). `src` is the proxy path the papers API gives; with none,
 * or when the picture fails to load, the frame shows a tile: the title's
 * initials on a color taken from the paper's id, so no paper is left blank.
 * The frame is white under the picture because a figure is drawn on white.
 */
export function PaperThumb({
  src,
  title,
  paperId,
  className = "",
}: {
  src: string | null | undefined;
  title: string;
  paperId: string | null | undefined;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // An error that fired before hydration never reaches onError.
  useEffect(() => {
    setFailed(false);
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, [src]);
  const frame = `relative aspect-video w-full overflow-hidden rounded-lg border border-border ${className}`;
  if (!src || failed) {
    const color = paperTileColor(paperId);
    return (
      <div
        aria-hidden
        data-paper-tile
        className={`${frame} paper-tile flex items-center justify-center`}
        style={
          {
            "--tc-light": color.light,
            "--tc-dark": color.dark,
          } as CSSProperties
        }
      >
        <span className="font-sans text-[clamp(18px,18cqw,40px)] font-bold tracking-tight">
          {paperInitials(title)}
        </span>
      </div>
    );
  }
  return (
    <div aria-hidden className={`${frame} bg-white`}>
      <img
        ref={img}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className="size-full object-cover"
      />
    </div>
  );
}
