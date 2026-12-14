import { useState } from "react";

/** A lab's square logo, or its first two letters when it has none or the image fails. */
export function OrgMark({
  org,
  logo,
  size = 28,
}: {
  org: string;
  logo: string | null;
  size?: 16 | 28 | 44;
}) {
  const [failed, setFailed] = useState(false);
  // A server-rendered image can fail before hydration attaches onError.
  const checkLoaded = (img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth === 0) setFailed(true);
  };
  const box =
    size === 44
      ? "size-11 rounded-xl text-[15px]"
      : size === 16
        ? "size-4 rounded-[4px] text-[8px]"
        : "size-7 rounded-md text-[11px]";
  if (logo && !failed)
    return (
      <img
        ref={checkLoaded}
        src={logo}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${box} shrink-0 bg-muted object-cover`}
      />
    );
  return (
    <span
      aria-hidden="true"
      className={`${box} flex shrink-0 items-center justify-center bg-muted font-semibold text-muted-foreground uppercase`}
    >
      {org.slice(0, 2)}
    </span>
  );
}
