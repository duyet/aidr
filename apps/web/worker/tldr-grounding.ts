import type { TldrBullet, TldrItem } from "./llm/tldr.js";
import { splitSentences } from "./sentences.js";

/** The TL;DR prompt asks for "about 2 sentences" and "the why must come from
 * the cited items". When a cited item holds only a headline the model writes
 * the second sentence anyway ("The move targets both cyber defense and crisis
 * handling."). A closing sentence is kept only when it shares content words
 * with the cited items' title and summary. */
export const MIN_GROUNDED_SHARE = 0.25;
/** Under this many content words a closing sentence says too little to judge. */
const MIN_JUDGED_WORDS = 3;

const STOP_WORDS: ReadonlySet<string> = new Set(
  "about after also been before between both could from have into more most only other over said says some such than that their them then there these they this those through under were what when where which while will with would your".split(
    " "
  )
);

function stem(word: string): string {
  const base = word.replace(/z/g, "s");
  return base.length > 5 ? base.replace(/(?:ing|ed|es|s|d|e)$/, "") : base;
}

function contentWords(text: string): string[] {
  const words =
    text
      .toLowerCase()
      .replace(/(\p{L})-(\p{L})/gu, "$1$2")
      .match(/[\p{L}\p{N}]+/gu) ?? [];
  return words
    .filter(
      (word) => /\d/.test(word) || (word.length >= 4 && !STOP_WORDS.has(word))
    )
    .map(stem);
}

function isGrounded(clause: string, source: ReadonlySet<string>): boolean {
  const words = contentWords(clause);
  if (words.length < MIN_JUDGED_WORDS) return true;
  const shared = words.filter((word) => source.has(word)).length;
  return shared / words.length >= MIN_GROUNDED_SHARE;
}

function dropLast(text: string): string {
  const sentences = splitSentences(text);
  return sentences.slice(0, -1).join(" ").trim();
}

/** The closing sentence of a bullet with two or more sentences when the cited
 * items do not support it, else null. */
export function ungroundedClosing(
  text: string,
  cited: readonly Pick<TldrItem, "title" | "summary">[]
): string | null {
  const sentences = splitSentences(text);
  if (cited.length === 0 || sentences.length < 2) return null;
  const source = new Set(
    contentWords(cited.map((i) => `${i.title} ${i.summary ?? ""}`).join(" "))
  );
  const closing = sentences.at(-1) ?? "";
  return isGrounded(closing, source) ? null : closing;
}

function ungroundedIds(
  bullets: readonly TldrBullet[],
  items: readonly Pick<TldrItem, "id" | "title" | "summary">[]
): Map<string, number> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const dropped = new Map<string, number>();
  for (const bullet of bullets) {
    const cited = bullet.item_ids.flatMap((id) => byId.get(id) ?? []);
    if (ungroundedClosing(bullet.text, cited) !== null) {
      dropped.set(
        bullet.item_ids.join(","),
        splitSentences(bullet.text).length
      );
    }
  }
  return dropped;
}

/** Removes the closing sentence of an English bullet that its cited items do
 * not support, and the closing sentence of the Vietnamese bullet citing the
 * same items when it has the same number of sentences. A bullet with one
 * sentence is never cut. */
export function groundTldrBullets(
  bullets: { en: TldrBullet[]; vi: TldrBullet[] },
  items: readonly Pick<TldrItem, "id" | "title" | "summary">[]
): { en: TldrBullet[]; vi: TldrBullet[] } {
  const dropped = ungroundedIds(bullets.en, items);
  if (dropped.size === 0) return bullets;
  const cut = (list: TldrBullet[]): TldrBullet[] =>
    list.map((bullet) => {
      const count = dropped.get(bullet.item_ids.join(","));
      if (count === undefined || splitSentences(bullet.text).length !== count) {
        return bullet;
      }
      const text = dropLast(bullet.text);
      return text ? { ...bullet, text } : bullet;
    });
  return { en: cut(bullets.en), vi: cut(bullets.vi) };
}
