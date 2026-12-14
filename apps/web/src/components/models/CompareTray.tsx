import { withLang } from "../../lib/locale-url";
import { COMPARE_MAX } from "../../lib/model-benchmarks";
import type { Lang } from "../../lib/types";

/** The bar that follows the reader while models are picked for comparison. */
export function CompareTray({
  selected,
  lang,
  onClear,
}: {
  selected: readonly string[];
  lang: Lang;
  onClear: () => void;
}) {
  const vi = lang === "vi";
  if (selected.length === 0) return null;
  return (
    <div className="sticky bottom-3 mt-6 flex items-center justify-between gap-3 rounded-full border border-border bg-card px-4 py-2 shadow-md">
      <span className="text-[14px] text-foreground">
        {vi
          ? `Đã chọn ${selected.length}/${COMPARE_MAX}`
          : `${selected.length} of ${COMPARE_MAX} selected`}
      </span>
      <span className="flex items-center gap-3">
        <button
          type="button"
          onClick={onClear}
          className="text-[14px] text-muted-foreground hover:text-foreground"
        >
          {vi ? "Bỏ chọn" : "Clear"}
        </button>
        {selected.length >= 2 ? (
          <a
            href={withLang(
              `/models/compare?ids=${selected.map(encodeURIComponent).join(",")}`,
              lang
            )}
            className="rounded-full bg-foreground px-4 py-1.5 text-[14px] font-medium text-background"
          >
            {vi ? "So sánh" : "Compare"}
          </a>
        ) : (
          <span className="text-[13px] text-muted-foreground">
            {vi ? "Chọn thêm 1 model" : "Pick one more"}
          </span>
        )}
      </span>
    </div>
  );
}
