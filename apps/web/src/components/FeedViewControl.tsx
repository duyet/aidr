import { LayoutGrid, LayoutPanelTop, List } from "lucide-react";
import { useLang } from "../lib/lang-context";
import { type FeedView, usePrefs } from "../lib/prefs";

const VIEWS: readonly {
  value: FeedView;
  en: string;
  vi: string;
  icon: typeof List;
}[] = [
  { value: "mix", en: "Mix", vi: "Trộn", icon: LayoutPanelTop },
  { value: "list", en: "List", vi: "Danh sách", icon: List },
  { value: "grid", en: "Grid", vi: "Lưới", icon: LayoutGrid },
];

/** The same three feed views as in Aa, next to a page heading. */
export function FeedViewControl({ className = "" }: { className?: string }) {
  const { prefs, setPrefs } = usePrefs();
  const lang = useLang();
  return (
    <fieldset className={`inline-flex items-center border-0 p-0 ${className}`}>
      <legend className="sr-only">
        {lang === "vi" ? "Cách xem" : "Feed view"}
      </legend>
      {VIEWS.map(({ value, en, vi, icon: Icon }) => {
        const name = lang === "vi" ? vi : en;
        const on = prefs.feedView === value;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            aria-label={name}
            title={name}
            onClick={() => setPrefs({ feedView: value })}
            className={`feed-view-btn inline-flex size-8 items-center justify-center rounded-md ${
              on
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Icon aria-hidden className="size-4" />
          </button>
        );
      })}
    </fieldset>
  );
}
