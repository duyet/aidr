import type { BriefStory } from "../../lib/brief";
import type { PlacedStory } from "../../lib/taste";
import type { Lang } from "../../lib/types";
import { reasonText } from "../topics/TasteBar";

/** Why this story stands higher than it does for everyone else. */
export function BriefReason({
  placed: { story, reason, raised },
  lang,
}: {
  placed: PlacedStory<BriefStory>;
  lang: Lang;
}) {
  if (!raised) return null;
  return (
    <span className="ph-no-capture min-w-0 text-[12.5px] leading-[1.5] text-body">
      {reasonText(reason, lang, story.item?.tags).replace(/\.$/, "")}
    </span>
  );
}
