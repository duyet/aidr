import { PHONE_PREFS_TRIGGER_CLASS } from "../../lib/chrome";
import type { Lang } from "../../lib/types";
import { PrefsPanel } from "../PrefsPanel";
import { SearchBox } from "../SearchBox";
import { TimelineMenu } from "./TimelineMenu";

export function CompactHeaderRow({
  lang,
  onLangChange,
  langToggleDisabled,
  searchPlaceholder,
}: {
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  langToggleDisabled: boolean;
  searchPlaceholder: string;
}) {
  return (
    <div className="flex h-12 items-center gap-1 px-3 min-[700px]:hidden">
      <TimelineMenu />
      <div className="min-w-0 flex-1 max-[359px]:min-w-11">
        <SearchBox placeholder={searchPlaceholder} lang={lang} compact />
      </div>
      <PrefsPanel
        onLangChange={onLangChange}
        langDisabled={langToggleDisabled}
        triggerClassName={PHONE_PREFS_TRIGGER_CLASS}
      />
    </div>
  );
}
