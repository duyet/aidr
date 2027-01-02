import type { PaperCard } from "./paper-board";
import { richPlain } from "./paper-deck";
import { META_DESCRIPTION_MAX, metaDescription } from "./seo";
import type { Lang } from "./types";

const NAMED_AUTHORS = 3;

/** One sentence: the text with a full stop when it ends with none. */
function sentence(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return !line || /[.!?…]$/.test(line) ? line : `${line}.`;
}

/**
 * The description of a paper's page: how its first slide sums the paper up,
 * then the main finding when both fit. A paper with no slides in `lang` is
 * described by its authors and arXiv number, never by the other language.
 */
export function paperHeadDescription(
  card: Pick<PaperCard, "paper_id" | "authors" | "deck" | "finding">,
  lang: Lang
): string {
  const lede = sentence(richPlain(card.deck?.slides[0]?.lede ?? []));
  const finding = sentence(card.finding?.title ?? "");
  const both = [lede, finding].filter(Boolean).join(" ");
  if (both)
    return both.length <= META_DESCRIPTION_MAX
      ? both
      : metaDescription(lede || finding);

  const vi = lang === "vi";
  const named = card.authors.slice(0, NAMED_AUTHORS).join(", ");
  const rest = card.authors.length - NAMED_AUTHORS;
  const others =
    rest > 0
      ? vi
        ? ` và ${rest} tác giả khác`
        : ` and ${rest} ${rest === 1 ? "other" : "others"}`
      : "";
  const by = named ? `${vi ? " của" : " by"} ${named}${others}` : "";
  return metaDescription(
    vi
      ? `Bài báo arXiv ${card.paper_id}${by}.`
      : `arXiv paper ${card.paper_id}${by}.`
  );
}
