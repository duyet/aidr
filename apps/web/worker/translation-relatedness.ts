import { extractProtectedTerms } from "./translation-terms.js";

/**
 * Does a Vietnamese row belong to the story it is stored under? The model
 * sometimes answers with another story's text (a sibling in the batch, or the
 * Bad/Good lines of its own prompt), and `i` or array order carries it to the
 * wrong item. Every other draft check asks whether the text breaks a rule,
 * never whether it is about this story, so such a row passes them all.
 *
 * Two-sided on purpose: a translation keeps the names and numbers of its
 * source and adds none. A row is foreign when it keeps none of the source's
 * and brings at least `MIN_FOREIGN_ANCHORS` of its own. Title Case words a
 * journalist translates ("Education Minister") never decide it alone.
 */

export const MIN_FOREIGN_ANCHORS = 3;

interface Text {
  title: string;
  summary: string;
}

/** Currencies, units and ubiquitous names the Vietnamese adds or keeps
 * whatever the story ("$5B" → "5 tỷ USD"). */
const COMMON_ANCHORS = new Set(
  "ai usd vnd eur gbp jpy cny cto ceo cfo llm llms gpu gpus api us uk eu un".split(
    " "
  )
);

/** Capitalized English words that open a sentence or a headline, so a
 * Vietnamese row sharing one proves nothing. */
const OPENING_WORDS = new Set(
  "this that with from what when where which while after before their there these those will have been over into about some more most than they then also just here your".split(
    " "
  )
);

const NAME_RE = /[A-Za-z][A-Za-z0-9]*(?:[.'’-][A-Za-z0-9]+)*/g;
const NUMBER_RE = /\d[\d.,]*\d|\d/g;

const fold = (word: string): string =>
  word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d");

/** Acronyms (DST, GPT-6.3), camelCase (OpenAI) and letter-digit mixes (H100):
 * names whatever the sentence. */
function isStrongName(word: string): boolean {
  return (
    /^[A-Z][A-Z0-9]+(?:[.-][A-Z0-9]+)*s?$/.test(word) ||
    /^[A-Za-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/.test(word) ||
    (/\d/.test(word) && /[A-Za-z]/.test(word))
  );
}

/** Digits only, so "50,000", "50.000" and "50000" match; one digit is too
 * common to mean anything. */
function numbersOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.match(NUMBER_RE) ?? []) {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 2) out.add(digits);
  }
  return out;
}

function strongNamesOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.match(NAME_RE) ?? []) {
    if (!isStrongName(word)) continue;
    const key = fold(word).replace(/'?s$/, "");
    if (key.length >= 2 && !COMMON_ANCHORS.has(key)) out.add(key);
  }
  return out;
}

/** Every capitalized word of at least four letters, hyphen parts apart:
 * "Instinct", "Khalifa", "Code" and "Shape" of "Code-Any-Shape". A Vietnamese
 * row about the story keeps most of them (names stay in English). */
function capitalizedWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.match(NAME_RE) ?? []) {
    for (const part of word.split(/[-.'’]/)) {
      const key = fold(part);
      if (
        /^\p{Lu}/u.test(part) &&
        key.length >= 4 &&
        !OPENING_WORDS.has(key) &&
        !COMMON_ANCHORS.has(key)
      ) {
        out.add(key);
      }
    }
  }
  return out;
}

/** True when `vi` repeats a line of the translate prompt's Bad/Good examples
 * for a story that does not name the example's subject. A small model that
 * loses the thread answers with the examples (prod 2026-11: three stories
 * stored "Clef ra mắt mô hình quyết định mở trọng lượng"). */
export function echoesExample(
  source: Text,
  vi: Text,
  examples: readonly string[]
): boolean {
  const sourceText = fold(`${source.title}\n${source.summary}`);
  const viText = fold(`${vi.title}\n${vi.summary}`);
  return examples.some((example) => {
    const subject = fold(example).split(/\s+/)[0] ?? "";
    return viText.includes(fold(example)) && !sourceText.includes(subject);
  });
}

/** True when `vi` keeps none of `source`'s names or numbers and introduces
 * at least `MIN_FOREIGN_ANCHORS` of its own. */
export function isForeignTranslation(source: Text, vi: Text): boolean {
  const sourceText = `${source.title}\n${source.summary}`;
  const viText = `${vi.title}\n${vi.summary}`;

  const sourceNames = new Set([
    ...strongNamesOf(sourceText),
    ...extractProtectedTerms(source).names.map(fold),
  ]);
  const sourceNumbers = numbersOf(sourceText);
  const viNames = strongNamesOf(viText);
  const viNumbers = numbersOf(viText);
  const viWords = new Set(
    (viText.match(NAME_RE) ?? []).flatMap((w) => w.split(/[-.'’]/).map(fold))
  );

  const kept =
    [...sourceNumbers].some((n) => viNumbers.has(n)) ||
    [...sourceNames, ...capitalizedWords(sourceText)].some(
      (n) =>
        !COMMON_ANCHORS.has(n) &&
        (viWords.has(n) || viWords.has(n.replace(/'?s$/, "")))
    );
  if (kept) return false;

  const introduced =
    [...viNames].filter((n) => !sourceNames.has(n)).length +
    [...viNumbers].filter((n) => !sourceNumbers.has(n)).length;
  return introduced >= MIN_FOREIGN_ANCHORS;
}
