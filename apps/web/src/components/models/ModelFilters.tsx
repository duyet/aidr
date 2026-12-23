import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import { SlidersHorizontal, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import {
  MODEL_CONTEXT_BANDS,
  MODEL_RELEASE_FILTERS,
  type ModelContextBand,
  type ModelReleaseFilter,
} from "../../lib/model-releases";
import { EYEBROW } from "../../lib/page-style";
import type { Lang } from "../../lib/types";

const PHONE_QUERY = "(max-width: 699px)";

function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function usePhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false
  );
}

/** English in both languages: model terms stay untranslated on the Models listing, as in the app (owner, 2026-12-13). */
const FILTER_LABELS: Record<ModelReleaseFilter, string> = {
  all: "All",
  upstream: "Upstream",
  flagship: "Flagship",
};

const CONTEXT_OPTIONS: (ModelContextBand | undefined)[] = [
  undefined,
  ...(Object.keys(MODEL_CONTEXT_BANDS) as ModelContextBand[]),
];

/** Labels as the app's `ModelFilter.Context`. */
const CONTEXT_LABELS: Record<ModelContextBand, string> = {
  "128k": "≥128K",
  "200k": "≥200K",
  "1m": "≥1M",
};

const OPTION =
  "rounded-full px-3.5 py-1.5 text-[14px] leading-none tabular-nums transition-colors max-[699px]:h-11";

function FilterControl({
  active,
  lang,
  onSelect,
}: {
  active: ModelReleaseFilter;
  lang: Lang;
  onSelect: (filter: ModelReleaseFilter) => void;
}) {
  return (
    <fieldset
      aria-label={lang === "vi" ? "Lọc model" : "Filter models"}
      className="inline-flex rounded-full border border-border bg-card p-0.5"
    >
      {MODEL_RELEASE_FILTERS.map((filter) => (
        <button
          key={filter}
          type="button"
          aria-pressed={active === filter}
          onClick={() => onSelect(filter)}
          className={`${OPTION} ${
            active === filter
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {FILTER_LABELS[filter]}
        </button>
      ))}
    </fieldset>
  );
}

function ContextControl({
  active,
  onSelect,
}: {
  active: ModelContextBand | undefined;
  onSelect: (band: ModelContextBand | undefined) => void;
}) {
  return (
    <fieldset
      aria-label="Context window"
      className="inline-flex rounded-full border border-border bg-card p-0.5"
    >
      {CONTEXT_OPTIONS.map((band) => (
        <button
          key={band ?? "any"}
          type="button"
          aria-pressed={active === band}
          onClick={() => onSelect(band)}
          className={`${OPTION} ${
            active === band
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {band ? CONTEXT_LABELS[band] : "Any"}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * The "Filters" button and the panel it opens: the release filter and the
 * context-window band. The button shows how many are active; the panel has
 * the clear action. Choices live in the URL, as before.
 */
export function ModelFilters({
  lang,
  filter,
  ctx,
  offerContext,
  onSelectFilter,
  onSelectContext,
  onClear,
}: {
  lang: Lang;
  filter: ModelReleaseFilter;
  ctx: ModelContextBand | undefined;
  offerContext: boolean;
  onSelectFilter: (filter: ModelReleaseFilter) => void;
  onSelectContext: (band: ModelContextBand | undefined) => void;
  onClear: () => void;
}) {
  const vi = lang === "vi";
  const phone = usePhone();
  const count = (filter === "all" ? 0 : 1) + (ctx ? 1 : 0);
  const label = vi ? "Bộ lọc" : "Filters";
  return (
    <Drawer side={phone ? "bottom" : "right"}>
      <DrawerTrigger
        className="btn-soft shrink-0 max-[699px]:h-11"
        aria-label={count ? `${label} (${count})` : label}
      >
        <SlidersHorizontal aria-hidden className="size-3.5" />
        {label}
        {count ? (
          <span className="tabular-nums" aria-hidden>
            {count}
          </span>
        ) : null}
      </DrawerTrigger>
      <DrawerBackdrop className="fixed inset-0 m-0 size-full max-h-none max-w-none border-0 bg-black/35 p-0 backdrop-blur-sm" />
      <DrawerContent className="flex flex-col bg-card text-card-foreground shadow-xl data-[side=bottom]:max-h-[85dvh] data-[side=bottom]:w-full data-[side=bottom]:rounded-t-2xl data-[side=right]:h-full data-[side=right]:w-[360px] data-[side=right]:max-w-full">
        {phone && (
          <div
            aria-hidden
            className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-input"
          />
        )}
        <div className="flex shrink-0 items-center justify-between gap-3 px-4 pt-3 pb-1">
          <DrawerTitle className="text-[15px] font-semibold text-foreground">
            {label}
          </DrawerTitle>
          <DrawerClose
            aria-label={vi ? "Đóng" : "Close"}
            className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-[699px]:size-11"
          >
            <X className="size-[15px]" strokeWidth={2} aria-hidden />
          </DrawerClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className={`${EYEBROW} mb-2`}>{vi ? "Phát hành" : "Releases"}</p>
          <FilterControl
            active={filter}
            lang={lang}
            onSelect={onSelectFilter}
          />
          {offerContext ? (
            <>
              <p className={`${EYEBROW} mt-4 mb-2`}>Context</p>
              <ContextControl active={ctx} onSelect={onSelectContext} />
            </>
          ) : null}
          <div className="mt-5 flex items-center gap-2">
            {count ? (
              <button
                type="button"
                onClick={onClear}
                className="btn-soft max-[699px]:h-11"
              >
                {vi ? "Xoá bộ lọc" : "Clear filters"}
              </button>
            ) : null}
            <DrawerClose className="btn-primary max-[699px]:h-11">
              {vi ? "Xong" : "Done"}
            </DrawerClose>
          </div>
          <DrawerDescription className="sr-only">
            {vi
              ? "Lọc bản phát hành model theo loại và cửa sổ ngữ cảnh."
              : "Filter model releases by kind and context window."}
          </DrawerDescription>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
