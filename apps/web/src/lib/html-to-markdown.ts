/**
 * A small HTML to Markdown converter for this site's own SSR output. It is a
 * tag tokenizer, not a parser: it trusts the markup we render ourselves and
 * needs no DOM, so it runs inside the Worker.
 */

export const MARKDOWN_MAX_BYTES = 50_000;

const DROPPED = new Set([
  "script",
  "style",
  "svg",
  "noscript",
  "template",
  "button",
  "nav",
  "form",
  "iframe",
  "head",
  "select",
  "textarea",
]);
const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "source"]);
const BLOCKS = new Set([
  "div",
  "section",
  "article",
  "header",
  "footer",
  "aside",
  "main",
  "figure",
  "figcaption",
  "dl",
  "dt",
  "dd",
  "details",
  "summary",
  "address",
  "ul",
  "ol",
  "tr",
  "caption",
]);

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  middot: "·",
  bull: "•",
  copy: "©",
  times: "×",
  rarr: "→",
  larr: "←",
};

// Private-use markers that survive whitespace cleanup, swapped back at the end.
const NEWLINE_IN_PRE = "\u0001";
const INDENT = "\u0002";
const PRE_SPACE = "\u0004";

const LEADING_INDENT = new RegExp(`^${INDENT}*`);
const LIST_GAP = new RegExp(
  `^(${INDENT}*(?:- |\\d+\\. ).*)\\n\\n(?=${INDENT}*(?:- |\\d+\\. ))`,
  "gm"
);

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, body: string) => {
      if (body[0] === "#") {
        const code =
          body[1]?.toLowerCase() === "x"
            ? Number.parseInt(body.slice(2), 16)
            : Number.parseInt(body.slice(1), 10);
        try {
          return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
        } catch {
          return whole;
        }
      }
      return ENTITIES[body.toLowerCase()] ?? whole;
    }
  );
}

const TAG_RE =
  /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;

function attr(attrs: string, name: string): string | null {
  const match = new RegExp(
    `(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+)))?(?=\\s|/|$)`,
    "i"
  ).exec(attrs);
  if (!match) return null;
  return decodeEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

function isHiddenByAttr(attrs: string): boolean {
  return (
    attr(attrs, "aria-hidden") === "true" || attr(attrs, "hidden") !== null
  );
}

function absoluteHref(raw: string, base: string): string | null {
  const href = raw.trim();
  if (!href || href.startsWith("#") || /^javascript:/i.test(href)) return null;
  try {
    return new URL(href, base).toString();
  } catch {
    return null;
  }
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Trim lines, collapse spaces and keep at most one blank line in a row. */
function tidy(text: string): string {
  const out: string[] = [];
  let blank = true;
  for (const raw of text.split("\n")) {
    const lead = LEADING_INDENT.exec(raw)?.[0] ?? "";
    const line = lead + raw.slice(lead.length).replace(/ {2,}/g, " ").trim();
    if (line === "" || line === lead) {
      if (!blank) out.push("");
      blank = true;
    } else {
      out.push(line.replace(/\s+$/, ""));
      blank = false;
    }
  }
  while (out.at(-1) === "") out.pop();
  return out.join("\n");
}

function firstMainInner(html: string): string {
  const open = /<main(?:\s[^>]*)?>/i.exec(html);
  if (!open) {
    const body = /<body(?:\s[^>]*)?>/i.exec(html);
    return body ? html.slice(body.index + body[0].length) : html;
  }
  const start = open.index + open[0].length;
  const end = html.indexOf("</main>", start);
  return html.slice(start, end === -1 ? undefined : end);
}

interface ListState {
  ordered: boolean;
  n: number;
}

export interface HtmlToMarkdownOptions {
  /** Absolute URL of the page, used to resolve relative links. */
  baseUrl: string;
}

export function htmlToMarkdown(
  html: string,
  { baseUrl }: HtmlToMarkdownOptions
): string {
  const source = firstMainInner(html);
  let out = "";
  const lists: ListState[] = [];
  const links: { start: number; href: string }[] = [];
  const quotes: number[] = [];
  let pre = 0;
  let skip: { name: string; depth: number } | null = null;
  let row: string[] | null = null;
  let rowsInTable = 0;
  let cellStart = -1;
  let inlineEnd = -1;

  const inLink = () => links.length > 0;
  const breakLine = (n: 1 | 2) => {
    if (inLink() || cellStart >= 0) {
      out += " ";
      return;
    }
    out += n === 2 ? "\n\n" : "\n";
  };

  const closeCell = () => {
    if (cellStart < 0) return;
    const cell = oneLine(out.slice(cellStart)).replace(/\|/g, "\\|");
    out = out.slice(0, cellStart);
    row?.push(cell);
    cellStart = -1;
  };
  const closeRow = () => {
    closeCell();
    if (!row) return;
    if (row.some((cell) => cell !== "")) {
      out += `\n| ${row.join(" | ")} |`;
      if (rowsInTable === 0) {
        out += `\n|${row.map(() => " --- |").join("")}`;
      }
      rowsInTable++;
    }
    row = null;
  };

  const text = (raw: string) => {
    if (pre > 0) {
      out += decodeEntities(raw)
        .replace(/\n/g, NEWLINE_IN_PRE)
        .replace(/ /g, PRE_SPACE);
      return;
    }
    const decoded = decodeEntities(raw).replace(/\s+/g, " ");
    // `code` or a link directly followed by a word would run together.
    if (out.length === inlineEnd && /^[\p{L}\p{N}]/u.test(decoded)) out += " ";
    out += decoded;
  };

  let last = 0;
  TAG_RE.lastIndex = 0;
  for (let m = TAG_RE.exec(source); m !== null; m = TAG_RE.exec(source)) {
    if (!skip && m.index > last) text(source.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[0].startsWith("<!--")) continue;
    const closing = m[1] === "/";
    const name = (m[2] ?? "").toLowerCase();
    const attrs = m[3] ?? "";
    const selfClosed = attrs.trimEnd().endsWith("/") || VOID.has(name);

    if (skip) {
      if (name === skip.name && !VOID.has(name)) {
        if (closing) {
          skip.depth--;
          if (skip.depth === 0) skip = null;
        } else if (!selfClosed) skip.depth++;
      }
      continue;
    }
    if (
      !closing &&
      !VOID.has(name) &&
      (DROPPED.has(name) || isHiddenByAttr(attrs))
    ) {
      if (!selfClosed) skip = { name, depth: 1 };
      continue;
    }
    if (!closing && VOID.has(name) && isHiddenByAttr(attrs)) continue;
    if (DROPPED.has(name)) continue;

    if (/^h[1-6]$/.test(name)) {
      if (closing) breakLine(2);
      else {
        breakLine(2);
        if (!inLink() && cellStart < 0)
          out += `${"#".repeat(Number(name[1]))} `;
      }
      continue;
    }
    switch (name) {
      case "p":
        breakLine(2);
        break;
      case "br":
        out += cellStart >= 0 || inLink() ? " " : "\n";
        break;
      case "hr":
        breakLine(2);
        break;
      case "ul":
      case "ol":
        if (closing) {
          lists.pop();
          breakLine(1);
        } else {
          lists.push({ ordered: name === "ol", n: 0 });
          breakLine(1);
        }
        break;
      case "li": {
        if (closing) {
          breakLine(1);
          break;
        }
        breakLine(1);
        const list = lists.at(-1);
        if (list) list.n++;
        const marker = list?.ordered ? `${list.n}. ` : "- ";
        if (!inLink() && cellStart < 0) {
          out += INDENT.repeat(Math.max(0, lists.length - 1) * 2) + marker;
        }
        break;
      }
      case "a": {
        if (closing) {
          const link = links.pop();
          if (!link) break;
          const label = oneLine(out.slice(link.start));
          out = out.slice(0, link.start);
          if (label) out += link.href ? `[${label}](${link.href})` : label;
          inlineEnd = out.length;
        } else {
          const href = absoluteHref(attr(attrs, "href") ?? "", baseUrl);
          if (out.length === inlineEnd) out += " ";
          // A link we cannot keep still keeps its text: track it with no href.
          links.push({ start: out.length, href: href ?? "" });
        }
        break;
      }
      case "span":
      case "label":
        if (closing) inlineEnd = out.length;
        break;
      case "strong":
      case "b":
        out += "**";
        break;
      case "em":
      case "i":
        out += "*";
        break;
      case "code":
        if (pre === 0) out += "`";
        if (closing && pre === 0) inlineEnd = out.length;
        break;
      case "pre":
        if (closing) {
          pre = Math.max(0, pre - 1);
          out += `${NEWLINE_IN_PRE}\`\`\`\n\n`;
        } else {
          out += "\n\n```\n";
          pre++;
        }
        break;
      case "blockquote":
        if (closing) {
          const start = quotes.pop();
          if (start === undefined) break;
          const body = tidy(out.slice(start));
          out = `${out.slice(0, start)}${body
            .split("\n")
            .map((line) => (line ? `> ${line}` : ">"))
            .join("\n")}\n\n`;
        } else {
          out += "\n\n";
          quotes.push(out.length);
        }
        break;
      case "table":
        if (closing) {
          closeRow();
          out += "\n\n";
        } else {
          out += "\n\n";
          rowsInTable = 0;
        }
        break;
      case "tr":
        if (closing) closeRow();
        else {
          closeRow();
          row = [];
        }
        break;
      case "th":
      case "td":
        if (closing) closeCell();
        else {
          closeCell();
          if (!row) row = [];
          cellStart = out.length;
        }
        break;
      case "img": {
        const alt = oneLine(attr(attrs, "alt") ?? "");
        if (alt) out += alt;
        break;
      }
      default:
        if (BLOCKS.has(name)) breakLine(1);
    }
  }
  if (!skip && last < source.length) text(source.slice(last));
  closeRow();

  return tidy(out)
    .replace(LIST_GAP, "$1\n")
    .replace(/\*\*\s*\*\*/g, "")
    .replace(new RegExp(NEWLINE_IN_PRE, "g"), "\n")
    .replace(new RegExp(INDENT, "g"), " ")
    .replace(new RegExp(PRE_SPACE, "g"), " ");
}

/** The text of the first `# ` line, or null. */
export function firstHeading(markdown: string): string | null {
  const match = /^# (.+)$/m.exec(markdown);
  return match?.[1]?.trim() || null;
}

/** Drop the first `# ` line, so a twin can write its own title once. */
export function withoutFirstHeading(markdown: string): string {
  return markdown.replace(/^# .+\n*/m, "").replace(/^\n+/, "");
}

const encoder = new TextEncoder();

export function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/**
 * Keep whole lines of `body` so that `body` plus a final notice fits in
 * `maxBytes`. Returns `body` unchanged when it already fits.
 */
export function truncateMarkdown(
  body: string,
  maxBytes: number,
  notice: string
): string {
  if (utf8Bytes(body) <= maxBytes) return body;
  const tail = `\n\n${notice}`;
  const budget = maxBytes - utf8Bytes(tail) - 8;
  const kept: string[] = [];
  let used = 0;
  for (const line of body.split("\n")) {
    const size = utf8Bytes(line) + 1;
    if (used + size > budget) break;
    kept.push(line);
    used += size;
  }
  let head = kept.join("\n").trimEnd();
  if ((head.match(/^```/gm) ?? []).length % 2 === 1) head += "\n```";
  return `${head}${tail}`;
}
