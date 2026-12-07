import { NAMED_ENTITIES } from "./html-entities";

const ENTITY_RE = /&(#\d+|#x[0-9a-f]+|[a-z]+);/gi;

function codePointText(cp: number, whole: string): string {
  // Surrogates and out-of-range values make fromCodePoint throw or emit a
  // lone surrogate; keep the source text instead of failing the item.
  if (!Number.isInteger(cp) || cp > 0x10ffff) return whole;
  if (cp >= 0xd800 && cp <= 0xdfff) return whole;
  return String.fromCodePoint(cp);
}

/**
 * Decodes HTML entities in one pass: `&amp;#039;` becomes `&#039;`, not
 * `'`, so text that meant to show an entity keeps it. The result is plain
 * text: `&lt;b&gt;` becomes the characters `<b>`, which every sink escapes.
 */
export function decodeHtmlEntitiesOnce(text: string): string {
  return text.replace(ENTITY_RE, (whole, body: string) => {
    if (body[0] !== "#") return NAMED_ENTITIES[body] ?? whole;
    const hex = body[1] === "x" || body[1] === "X";
    const cp = hex
      ? Number.parseInt(body.slice(2), 16)
      : Number.parseInt(body.slice(1), 10);
    return codePointText(cp, whole);
  });
}

/** A leading wire marker ("UPDATE:", "BREAKING:", "Cập nhật:") that says
 *  nothing about the story. The colon is required so "Update to Gemini"
 *  stays as written. */
const TITLE_MARKER_RE =
  /^\s*(?:(?:update[ds]?|breaking(?:\s+news)?|cập\s+nhật|tin\s+nóng)\s*:\s*)+/iu;

export function stripTitleMarker(title: string): string {
  const stripped = title.replace(TITLE_MARKER_RE, "");
  return stripped.trim() ? stripped : title;
}

/** A trailing "(Kiran Stacey/The Guardian)" credit that aggregators append
 *  to a headline. The person part needs two capitalized words, so a
 *  parenthetical such as "(iOS/Android)", "(Mac/PC)" or "(1/2)" stays. */
const NAME = String.raw`\p{Lu}[\p{L}.'’-]*`;
const TITLE_BYLINE_RE = new RegExp(
  String.raw`\s*\(\s*${NAME}(?:\s+${NAME})+\s*/\s*\p{Lu}[^()/]{1,40}\)\s*$`,
  "u"
);

export function stripTitleByline(title: string): string {
  const stripped = title.replace(TITLE_BYLINE_RE, "").trim();
  return stripped || title;
}

export function cleanTitle(title: string): string {
  return stripTitleByline(
    stripTitleMarker(decodeHtmlEntitiesOnce(title)).trim()
  );
}
