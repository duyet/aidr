let scanOps = 0;

export function resetScanOps(): void {
  scanOps = 0;
}

export function readScanOps(): number {
  return scanOps;
}

const SENTENCE_END = /[.!?…]/;
const CLOSERS = /["'”’)\]]/;

const NEVER_ENDS = new Set([
  "No",
  "Nos",
  "Mr",
  "Mrs",
  "Ms",
  "Dr",
  "Prof",
  "Sr",
  "Jr",
  "St",
  "Mt",
  "Dept",
  "Govt",
  "Gen",
  "Gov",
  "Sen",
  "Rep",
  "vs",
  "e.g",
  "i.e",
]);

const ENDS_BEFORE_CAPITAL = new Set([
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Sept",
  "Oct",
  "Nov",
  "Dec",
  "Inc",
  "Corp",
  "Co",
  "Cos",
  "Bros",
  "Assn",
  "Ltd",
  "etc",
  "approx",
]);

function isInitialismPeriod(value: string, index: number): boolean {
  const prev = value[index - 1];
  if (!prev || !/^[A-Z]$/.test(prev)) return false;
  const before = value[index - 2];
  return before === undefined || before === "." || /\s/.test(before);
}

const MAX_ABBREVIATION = 16;

const WORD_CHAR = /[A-Za-z.]/;

function wordBefore(value: string, index: number): string | undefined {
  const floor = Math.max(0, index - MAX_ABBREVIATION);
  let start = index;
  while (start > floor && WORD_CHAR.test(value[start - 1] ?? "")) {
    scanOps++;
    start--;
  }
  if (start === floor && start > 0 && WORD_CHAR.test(value[start - 1] ?? "")) {
    return undefined;
  }
  return value.slice(start, index).replace(/^\.+/, "") || undefined;
}

const SENTENCE_START = /[\p{Lu}\p{Nd}"'“‘«([{]/u;

const LINK_START =
  /(?:https?:\/\/|www\.)\S|(?=[\w.-]*[A-Za-z])[A-Za-z0-9][\w.-]*\/[\w.-]/y;

function startsLink(value: string, index: number): boolean {
  scanOps++;
  LINK_START.lastIndex = index;
  return LINK_START.test(value);
}

function isAbbreviationPeriod(
  value: string,
  index: number,
  next: string | undefined
) {
  const word = wordBefore(value, index);
  if (!word) return false;
  if (NEVER_ENDS.has(word)) return true;
  return (
    ENDS_BEFORE_CAPITAL.has(word) &&
    (next === undefined || !/\p{Lu}/u.test(next))
  );
}

export function sentenceEnds(value: string): number[] {
  const ends: number[] = [];
  for (let i = 0; i < value.length; i++) {
    scanOps++;
    if (!SENTENCE_END.test(value[i] ?? "")) continue;
    let end = i + 1;
    while (end < value.length && CLOSERS.test(value[end] ?? "")) {
      scanOps++;
      end++;
    }
    if (end < value.length && !/\s/.test(value[end] ?? "")) continue;
    let nextAt = end;
    while (nextAt < value.length && /\s/.test(value[nextAt] ?? "")) {
      scanOps++;
      nextAt++;
    }
    const next = value[nextAt];
    if (
      next !== undefined &&
      !SENTENCE_START.test(next) &&
      !startsLink(value, nextAt)
    ) {
      continue;
    }
    if (
      value[i] === "." &&
      (isInitialismPeriod(value, i) || isAbbreviationPeriod(value, i, next))
    ) {
      continue;
    }
    ends.push(end);
  }
  return ends;
}

export function splitSentences(value: string): string[] {
  const text = value.trim();
  const parts: string[] = [];
  let start = 0;
  for (const end of sentenceEnds(text)) {
    parts.push(text.slice(start, end).trim());
    start = end;
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

export function firstSentence(value: string): string {
  return splitSentences(value.replace(/\s+/g, " "))[0] ?? "";
}

const LOOKAHEAD = 32;

export function lastSentenceEnd(value: string, max: number): number {
  let best = -1;
  for (const end of sentenceEnds(value.slice(0, max + LOOKAHEAD))) {
    if (end > max) break;
    best = end;
  }
  return best;
}
