import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { ChevronDown, ChevronUp, Equal, ImageIcon, Menu } from "lucide-react";
import { track } from "../lib/analytics/track";
import {
  type BriefView,
  type TldrCount,
  type TldrView,
  usePrefs,
} from "../lib/prefs";
import { tldrCountOptions, tldrShownCount } from "../lib/tldr-links";
import type { Lang } from "../lib/types";
import { Bi } from "./Bi";

const GROUP_CLASS = "flex gap-0.5 rounded-full bg-muted p-0.5 text-[13px]";
const ITEM_CLASS =
  "inline-flex items-center justify-center rounded-full text-muted-foreground transition-[background-color,color] duration-150 data-checked:bg-primary data-checked:text-primary-foreground data-unchecked:hover:bg-muted data-unchecked:hover:text-foreground";

export function TldrViewSwitch({
  lang,
  view,
  onChange,
  onIntent,
}: {
  lang: Lang;
  view: TldrView;
  onChange: (view: TldrView) => void;
  onIntent?: () => void;
}) {
  const views: { value: TldrView; Icon: typeof ImageIcon; label: string }[] = [
    {
      value: "image",
      Icon: ImageIcon,
      label: lang === "vi" ? "Xem ảnh tóm tắt" : "Show day card",
    },
    {
      value: "rows2",
      Icon: Equal,
      label: lang === "vi" ? "Chữ, 2 dòng mỗi tin" : "2 rows",
    },
    {
      value: "rows3",
      Icon: Menu,
      label: lang === "vi" ? "Chữ, 3 dòng mỗi tin" : "3 rows",
    },
  ];
  return (
    <SegmentedControl
      aria-label={lang === "vi" ? "Kiểu hiển thị" : "View"}
      value={view}
      onValueChange={(next) => {
        const picked = views.find((v) => v.value === next);
        if (picked) onChange(picked.value);
      }}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={GROUP_CLASS}
    >
      {views.map(({ value, Icon, label }) => (
        <SegmentedControlItem
          key={value}
          value={value}
          aria-label={label}
          title={label}
          className={`${ITEM_CLASS} h-11 w-11 sm:h-7 sm:w-9`}
        >
          <Icon className="size-3.5" aria-hidden />
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

const BRIEF_VIEWS: { value: BriefView; en: string; vi: string }[] = [
  { value: "photos", en: "Photos", vi: "Ảnh" },
  { value: "text", en: "Text", vi: "Chữ" },
  { value: "titles", en: "Titles", vi: "Tiêu đề" },
];

/** What each story in the home card shows. Any pick also leaves the day card image. */
export function BriefViewSwitch({ lang }: { lang: Lang }) {
  const { prefs, setPrefs } = usePrefs();
  return (
    <SegmentedControl
      aria-label={lang === "vi" ? "Mỗi tin hiện" : "Show stories as"}
      value={prefs.tldrView === "image" ? null : prefs.briefView}
      onValueChange={(next) => {
        const picked = BRIEF_VIEWS.find((v) => v.value === next)?.value;
        if (!picked) return;
        track("prefs_change", { pref: "briefView", pref_value: picked });
        setPrefs({
          briefView: picked,
          ...(prefs.tldrView === "image" ? { tldrView: "rows2" } : {}),
          ...(picked === "photos" ? { thumbs: true } : {}),
        });
      }}
      className={GROUP_CLASS}
    >
      {BRIEF_VIEWS.map((v) => (
        <SegmentedControlItem
          key={v.value}
          value={v.value}
          className={`${ITEM_CLASS} h-11 min-w-11 px-3 sm:h-7`}
        >
          {v[lang]}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

export function TldrCountSwitch({
  lang,
  options,
  selected,
  onChange,
}: {
  lang: Lang;
  options: { effective: number; nominal: TldrCount }[];
  selected: TldrCount;
  onChange: (nominal: TldrCount) => void;
}) {
  return (
    <SegmentedControl
      aria-label={lang === "vi" ? "Số tin hiển thị" : "Stories shown"}
      value={String(selected)}
      onValueChange={(next) => {
        const option = options.find((o) => String(o.nominal) === next);
        if (option) onChange(option.nominal);
      }}
      className={GROUP_CLASS}
    >
      {options.map((o) => (
        <SegmentedControlItem
          key={o.nominal}
          value={String(o.nominal)}
          className={`${ITEM_CLASS} h-11 min-w-11 px-2.5 tabular-nums sm:h-7 sm:min-w-9`}
        >
          {o.effective}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

/** How many brief stories show, and the next step up or back down. */
export function useTldrCount(total: number, wanted: TldrCount) {
  const { setPrefs } = usePrefs();
  const options = tldrCountOptions(total);
  const selected =
    options.find((o) => o.nominal === wanted) ?? options[options.length - 1];
  const index = selected ? options.indexOf(selected) : -1;
  return {
    options,
    selected,
    shown: tldrShownCount(total, wanted),
    more: index >= 0 ? options[index + 1]?.nominal : undefined,
    less: index > 0 ? options[0].nominal : undefined,
    setCount: (nominal: TldrCount) => {
      track("prefs_change", { pref: "tldrCount", pref_value: `${nominal}` });
      setPrefs({ tldrCount: nominal });
    },
  };
}

export function TldrMoreButton({
  more,
  less,
  setCount,
}: Pick<ReturnType<typeof useTldrCount>, "more" | "less" | "setCount">) {
  const next = more ?? less;
  if (next === undefined) return null;
  return (
    <button
      type="button"
      onClick={() => setCount(next)}
      className="btn-link mt-1"
    >
      {more ? (
        <Bi inline vi="Xem thêm" en="Show more" />
      ) : (
        <Bi inline vi="Thu gọn" en="Show less" />
      )}
      {more ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
    </button>
  );
}
