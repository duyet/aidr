import { useState } from "react";
import type { Lang } from "../../lib/types";

export function SettingsPreview({ lang, src }: { lang: Lang; src: string }) {
  const t = (en: string, vi: string) => (lang === "vi" ? vi : en);
  const [loadedSrc, setLoadedSrc] = useState("");
  const loaded = loadedSrc === src;

  return (
    <div className="relative">
      {!loaded && (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground"
        >
          {t("Loading preview…", "Đang tải bản xem trước…")}
        </div>
      )}
      <iframe
        title={t("Digest preview", "Xem trước bản tin")}
        className={`h-96 w-full rounded-xl bg-muted transition-opacity duration-300 motion-reduce:transition-none ${
          loaded ? "opacity-100" : "opacity-0"
        }`}
        src={src}
        onLoad={() => setLoadedSrc(src)}
      />
    </div>
  );
}
