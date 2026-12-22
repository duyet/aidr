import { highlightTitle, tagsForHighlight } from "./highlight";

type KeywordKind = "num" | "entity";

export interface KeywordSegment {
  text: string;
  kind: KeywordKind | null;
}

const MAX_NUMBERS = 4;

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/giu;

const NUM = String.raw`\d+(?:[.,]\d+)*`;
const APPROX = String.raw`[~≈]\s?`;
const CUR_PREFIX = String.raw`(?:US\$|\$|€|£|¥)\s?`;
const SCALE_LETTER = String.raw`[kmbt](?![\p{L}\p{N}])`;
const SCALE_WORD = String.raw`(?:nghìn tỷ|ngàn tỷ|nghìn tỉ|ngàn tỉ|nghìn|ngàn|triệu|tỷ|tỉ|thousand|million|billion|trillion|bn|mn)(?![\p{L}\p{N}])`;
const CUR_WORD = String.raw`(?:USD|VND|EUR|đô la(?: Mỹ)?|đô|đồng)(?![\p{L}\p{N}])`;
const PERCENT = String.raw`(?:\s?%|\s(?:phần trăm|percent)(?![\p{L}\p{N}]))`;
const MULTIPLIER = String.raw`[x×](?![\p{L}\p{N}])`;

const NUMBER_RE = new RegExp(
  String.raw`(?<![\p{L}\p{N}_\-./:@#])` +
    `(?<approx>${APPROX})?` +
    `(?<cur>${CUR_PREFIX})?` +
    `${NUM}` +
    `(?:(?<letter>${SCALE_LETTER})|(?<mult>${MULTIPLIER}))?` +
    `(?:\\s(?<scale>${SCALE_WORD}))?` +
    `(?:\\s(?<curword>${CUR_WORD}))?` +
    `(?<pct>${PERCENT})?` +
    String.raw`\+?` +
    String.raw`(?![\p{L}\p{N}])`,
  "giu"
);

/** The rest of a version after a matched name: "-5.6", "3.5", "-4o", or ".6"
    when the name already ends in a digit. */
const VERSION_TAIL_RE =
  /^(?:-?\d+(?:\.\d+)*|(?:\.\d+)+)\p{L}?(?![\p{L}\p{N}])/u;

function versionTail(name: string, rest: string): string {
  const tail = VERSION_TAIL_RE.exec(rest)?.[0] ?? "";
  if (tail.startsWith(".") && !/\d$/.test(name)) return "";
  return tail;
}

/** The name without its version, so every GPT keeps the GPT color. */
export function withoutVersion(name: string): string {
  return name.replace(/[\s-]?\d+(?:\.\d+)*\p{L}?$/u, "") || name;
}

interface Range {
  start: number;
  end: number;
  kind: KeywordKind;
}

function urlRanges(text: string): Array<{ start: number; end: number }> {
  return [...text.matchAll(URL_RE)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
}

function overlaps(
  a: { start: number; end: number },
  list: ReadonlyArray<{ start: number; end: number }>
): boolean {
  return list.some((b) => a.start < b.end && a.end > b.start);
}

export function numberRanges(
  text: string
): Array<{ start: number; end: number }> {
  const urls = urlRanges(text);
  const out: Array<{ start: number; end: number }> = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    if (out.length >= MAX_NUMBERS) break;
    const g = m.groups ?? {};
    const marked =
      g.approx || g.cur || g.letter || g.mult || g.scale || g.curword || g.pct;
    if (!marked) continue;
    const range = { start: m.index, end: m.index + m[0].length };
    if (overlaps(range, urls)) continue;
    out.push(range);
  }
  return out;
}

function appearsAsName(text: string, needle: string): boolean {
  const lower = text.toLowerCase();
  const n = needle.toLowerCase();
  let from = 0;
  while (n) {
    const at = lower.indexOf(n, from);
    if (at < 0) return false;
    const end = at + n.length;
    const before = at > 0 ? text[at - 1] : "";
    const after = end < text.length ? text[end] : "";
    const glued = /\p{L}/u.test(before) || /\p{L}/u.test(after);
    if (!glued && /\p{Lu}/u.test(text.slice(at, end))) return true;
    from = at + 1;
  }
  return false;
}

export function entityRanges(
  text: string,
  tags: string[]
): Array<{ start: number; end: number }> {
  const urls = urlRanges(text);
  let masked = text;
  for (const u of urls) {
    masked =
      masked.slice(0, u.start) +
      " ".repeat(u.end - u.start) +
      masked.slice(u.end);
  }
  const candidates = tagsForHighlight(tags).filter((tag) =>
    appearsAsName(masked, tag.trim())
  );
  const out: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (const seg of highlightTitle(masked, candidates)) {
    const start = cursor;
    cursor += seg.text.length;
    if (seg.highlighted && /\p{Lu}/u.test(seg.text)) {
      const end = cursor + versionTail(seg.text, masked.slice(cursor)).length;
      out.push({ start, end });
    }
  }
  return out;
}

export function highlightKeywords(
  text: string,
  tags: string[] = []
): KeywordSegment[] {
  if (!text) return [{ text, kind: null }];
  const ranges: Range[] = numberRanges(text).map((r) => ({
    ...r,
    kind: "num",
  }));
  for (const r of entityRanges(text, tags)) {
    if (!overlaps(r, ranges)) ranges.push({ ...r, kind: "entity" });
  }
  if (ranges.length === 0) return [{ text, kind: null }];
  ranges.sort((a, b) => a.start - b.start);
  const out: KeywordSegment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start > cursor) {
      out.push({ text: text.slice(cursor, r.start), kind: null });
    }
    out.push({ text: text.slice(r.start, r.end), kind: r.kind });
    cursor = r.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), kind: null });
  return out;
}
