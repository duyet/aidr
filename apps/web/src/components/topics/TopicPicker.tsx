import { Button } from "@ui-sdk/react/button";
import { Toggle as Chip, ToggleGroup } from "@ui-sdk/react/toggle";
import {
  cleanInterests,
  INTEREST_IDS,
  INTEREST_TITLES,
  ROLE_TITLES,
  ROLES,
} from "../../lib/interests";
import { useLang } from "../../lib/lang-context";
import { usePrefs } from "../../lib/prefs";
import { Bi } from "../Bi";
import { Toggle } from "../prefs/controls";

const CHIP =
  "rounded-full border border-input px-3 py-1.5 text-[12.5px] font-medium leading-tight text-muted-foreground transition-colors hover:text-foreground data-[pressed]:border-foreground data-[pressed]:bg-foreground data-[pressed]:text-background outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Role presets, topic chips and the filter switch. Choices stay in this
 * browser, so PostHog autocapture skips them (`ph-no-capture`). */
export function TopicPicker() {
  const lang = useLang();
  const { prefs, setPrefs } = usePrefs();
  const t = (en: string, vi: string) => (lang === "vi" ? vi : en);

  return (
    <div className="ph-no-capture flex flex-col gap-3">
      <p className="text-[12.5px] text-muted-foreground">
        <Bi
          vi="Chủ đề bạn chọn được đưa lên sau 3 tin đầu. Chọn vai trò để bắt đầu."
          en="Your topics move up after the top 3 stories. Pick a role to start."
          inline
        />
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings its own box styles */}
      <div
        role="group"
        aria-label={t("Roles", "Vai trò")}
        className="flex flex-wrap gap-1.5"
      >
        {ROLES.map((role) => (
          <Button
            key={role.id}
            onClick={() =>
              setPrefs({ interests: cleanInterests(role.interests) })
            }
            className="btn-soft"
          >
            {ROLE_TITLES[role.id][lang]}
          </Button>
        ))}
      </div>
      <ToggleGroup
        multiple
        aria-label={t("Topics", "Chủ đề")}
        value={prefs.interests}
        onValueChange={(next) => setPrefs({ interests: cleanInterests(next) })}
        className="flex flex-wrap gap-1.5"
      >
        {INTEREST_IDS.map((id) => (
          <Chip key={id} value={id} className={CHIP}>
            {INTEREST_TITLES[id][lang]}
          </Chip>
        ))}
      </ToggleGroup>
      <Toggle
        label={<Bi vi="Chỉ chủ đề của tôi" en="Only my topics" inline />}
        checked={prefs.onlyMyTopics}
        onChange={(onlyMyTopics) => setPrefs({ onlyMyTopics })}
      />
    </div>
  );
}
