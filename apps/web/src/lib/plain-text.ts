import { NAMED_ENTITIES } from "./html-entities";

const ENTITY_RE = /&(#\d+|#x[0-9a-f]+|[a-z]+);/gi;

function codePointText(cp: number, whole: string): string {
  if (!Number.isInteger(cp) || cp > 0x10ffff) return whole;
  if (cp >= 0xd800 && cp <= 0xdfff) return whole;
  return String.fromCodePoint(cp);
}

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

const TITLE_MARKER_RE =
  /^\s*(?:(?:update[ds]?|breaking(?:\s+news)?|cập\s+nhật|tin\s+nóng)\s*:\s*)+/iu;

export function stripTitleMarker(title: string): string {
  const stripped = title.replace(TITLE_MARKER_RE, "");
  return stripped.trim() ? stripped : title;
}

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
