import { Button } from "@ui-sdk/react/button";
import { Toggle as Chip, ToggleGroup } from "@ui-sdk/react/toggle";
import type { CSSProperties } from "react";
import {
  cleanInterests,
  INTEREST_IDS,
  INTEREST_TITLES,
  ROLE_TITLES,
  ROLES,
} from "../../lib/interests";
import { useLang } from "../../lib/lang-context";
import { usePrefs } from "../../lib/prefs";
import { interestColor } from "../../lib/topic-color";
import { Bi } from "../Bi";
import { Toggle } from "../prefs/controls";

const CHIP =
  "topic-chip inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-medium leading-tight transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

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
          <Chip
            key={id}
            value={id}
            className={CHIP}
            style={
              {
                "--tc-light": interestColor(id).light,
                "--tc-dark": interestColor(id).dark,
              } as CSSProperties
            }
          >
            <span
              aria-hidden="true"
              className="topic-chip-dot size-1.5 shrink-0 rounded-full"
            />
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
