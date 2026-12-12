import { extractProtectedTerms } from "./translation-terms.js";

export const MIN_FOREIGN_ANCHORS = 3;

interface Text {
  title: string;
  summary: string;
}

const COMMON_ANCHORS = new Set(
  "ai usd vnd eur gbp jpy cny cto ceo cfo llm llms gpu gpus api us uk eu un".split(
    " "
  )
);

const OPENING_WORDS = new Set(
  "this that with from what when where which while after before their there these those will have been over into about some more most than they then also just here your".split(
    " "
  )
);

const NAME_RE = /[A-Za-z][A-Za-z0-9]*(?:[.'’-][A-Za-z0-9]+)*/g;
const NUMBER_RE = /\d[\d.,]*\d|\d/g;

const fold = (word: string): string =>
  word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d");

function isStrongName(word: string): boolean {
  return (
    /^[A-Z][A-Z0-9]+(?:[.-][A-Z0-9]+)*s?$/.test(word) ||
    /^[A-Za-z][a-z0-9]*[A-Z][A-Za-z0-9]*$/.test(word) ||
    (/\d/.test(word) && /[A-Za-z]/.test(word))
  );
}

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
