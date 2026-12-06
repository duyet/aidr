import { track } from "../lib/analytics/track";
import { IOS_APP_STORE_URL } from "../lib/site";
import type { Lang } from "../lib/types";

type Placement = "home_rail" | "ios_page";

/** Apple's official "Download on the App Store" badge, unmodified, per language. */
export function AppStoreBadge({
  lang,
  placement,
}: {
  lang: Lang;
  placement: Placement;
}) {
  return (
    <a
      href={IOS_APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => track("nav_click", { to: "app_store", placement })}
      className="inline-block shrink-0 rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <img
        src={`/media/ios/app-store-badge-${lang}.svg`}
        alt={
          lang === "vi" ? "Tải về trên App Store" : "Download on the App Store"
        }
        width={120}
        height={40}
        className="h-10 w-auto"
      />
    </a>
  );
}

/** QR code for the App Store listing. Hidden on phones and touch screens,
 *  where the reader cannot scan their own screen. The SVG carries its own
 *  white background and quiet zone, so it scans in dark mode too. */
export function AppStoreQr({ lang, size }: { lang: Lang; size: number }) {
  return (
    <figure className="flex shrink-0 items-center gap-3 max-sm:hidden [@media(hover:none)]:hidden">
      <img
        src="/media/ios/app-store-qr.svg"
        alt={
          lang === "vi"
            ? "Mã QR tới AI;DR trên App Store"
            : "QR code for AI;DR on the App Store"
        }
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className="rounded-[6px] border border-border"
      />
      <figcaption className="max-w-[9rem] text-[12.5px] leading-snug text-muted-foreground">
        {lang === "vi"
          ? "Quét bằng camera iPhone để cài ứng dụng"
          : "Scan with your iPhone camera to install"}
      </figcaption>
    </figure>
  );
}
