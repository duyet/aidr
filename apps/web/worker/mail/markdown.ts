import { escapeHtml } from "../../src/lib/escape-html.js";

/** Minimal markdown → email HTML. Escape first, then restore a small
 *  allowlist of inline/block marks. Links must be http(s). */

export { escapeHtml };

export function safeHref(raw: string): string | null {
  const href = raw.trim();
  if (!/^https?:\/\//i.test(href)) return null;
  try {
    const url = new URL(href);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

type HrefTagger = (href: string) => string;

/** A line that is only an image, `![alt](src)`, or a linked one,
 *  `[![alt](src)](href)`. It becomes a centered block with its own width in
 *  pixels from a trailing `{w=NNN}`. Gmail and Outlook ignore SVG and WebP,
 *  so the source is a PNG or JPEG over https. */
const IMAGE_LINE =
  /^(?:\[)?!\[([^\]]*)\]\(([^)\s]+)\)(?:\]\(([^)\s]+)\))?(?:\{w=(\d{2,3})\})?$/;

function imageBlock(line: string, tagHref: HrefTagger): string | null {
  const match = IMAGE_LINE.exec(line.trim());
  if (!match) return null;
  const [, alt, rawSrc, rawHref, width] = match;
  const src = safeHref(rawSrc);
  if (!src) return null;
  const px = Math.min(Number(width) || 560, 560);
  const img = `<img src="${escapeHtml(src)}" width="${px}" alt="${escapeHtml(alt)}" style="display:block;margin:0 auto;width:100%;max-width:${px}px;height:auto;border:0;outline:none;text-decoration:none;-ms-interpolation-mode:bicubic">`;
  const href = rawHref ? safeHref(rawHref) : null;
  const inner = href
    ? `<a href="${escapeHtml(tagHref(href))}" target="_blank" style="text-decoration:none;border:0">${img}</a>`
    : img;
  return `<div style="margin:0 0 20px;text-align:center">${inner}</div>`;
}

function inline(text: string, tagHref: HrefTagger): string {
  let html = escapeHtml(text);
  html = html.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_match, label: string, href: string) => {
      const safe = safeHref(href.replace(/&amp;/g, "&"));
      if (!safe) return label;
      const tagged = tagHref(safe);
      return `<a href="${escapeHtml(tagged)}" style="color:#0a0a0a;text-decoration:underline">${label}</a>`;
    }
  );
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");
  html = html.replace(
    /`([^`]+)`/g,
    '<code style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;background:#f5f5f5;padding:1px 4px;border-radius:4px">$1</code>'
  );
  return html;
}

function isBullet(line: string): boolean {
  return /^[-*]\s+/.test(line);
}

function isOrdered(line: string): boolean {
  return /^\d+\.\s+/.test(line);
}

function headingLevel(line: string): number {
  const match = /^(#{1,3})\s+(.+)$/.exec(line);
  return match ? match[1].length : 0;
}

const HEADING_STYLE: Record<number, string> = {
  1: "margin:0 0 16px;font-size:18px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:#0a0a0a",
  2: "margin:24px 0 12px;font-size:15px;line-height:1.35;font-weight:600;letter-spacing:-0.01em;color:#0a0a0a",
  3: "margin:20px 0 8px;font-size:14px;line-height:1.4;font-weight:600;color:#0a0a0a",
};

function listHtml(
  lines: string[],
  ordered: boolean,
  tagHref: HrefTagger
): string {
  const tag = ordered ? "ol" : "ul";
  const items = lines
    .map((line) =>
      ordered ? line.replace(/^\d+\.\s+/, "") : line.replace(/^[-*]\s+/, "")
    )
    .map(
      (item) =>
        `<li style="margin:0 0 8px;padding:0">${inline(item, tagHref)}</li>`
    )
    .join("");
  return `<${tag} style="margin:0 0 20px;padding:0 0 0 22px;color:#0a0a0a;font-size:14px;line-height:1.6">${items}</${tag}>`;
}

export function markdownToEmailHtml(
  md: string,
  tagHref: HrefTagger = (href) => href
): string {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    const image = imageBlock(line, tagHref);
    if (image) {
      blocks.push(image);
      i++;
      continue;
    }
    const level = headingLevel(line);
    if (level) {
      const text = line.replace(/^#{1,3}\s+/, "");
      const tag = `h${level}` as "h1" | "h2" | "h3";
      blocks.push(
        `<${tag} style="${HEADING_STYLE[level]}">${inline(text, tagHref)}</${tag}>`
      );
      i++;
      continue;
    }
    if (isBullet(line) || isOrdered(line)) {
      const ordered = isOrdered(line);
      const group: string[] = [];
      while (
        i < lines.length &&
        (ordered ? isOrdered(lines[i]) : isBullet(lines[i]))
      ) {
        group.push(lines[i]);
        i++;
      }
      blocks.push(listHtml(group, ordered, tagHref));
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !headingLevel(lines[i]) &&
      !IMAGE_LINE.test(lines[i].trim()) &&
      !isBullet(lines[i]) &&
      !isOrdered(lines[i])
    ) {
      para.push(lines[i]);
      i++;
    }
    blocks.push(
      `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#0a0a0a">${inline(para.join(" "), tagHref)}</p>`
    );
  }
  return blocks.join("\n");
}

export function markdownToPlainText(
  md: string,
  tagHref: HrefTagger = (href) => href
): string {
  return md
    .replace(/\r\n/g, "\n")
    .replace(
      /^\[?!\[([^\]]*)\]\([^)\s]+\)(?:\]\(([^)\s]+)\))?(?:\{w=\d+\})?$/gm,
      (_m, alt: string, href?: string) =>
        href ? `${alt} (${tagHref(href)})` : alt
    )
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      (_m, label: string, href: string) => `${label} (${tagHref(href)})`
    )
    .replace(/^[-*]\s+/gm, "• ")
    .replace(/^\d+\.\s+/gm, (match) => match)
    .trim();
}
