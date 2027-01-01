import { AB_SCRIPT, AB_STYLE } from "./ab";
import { URL_PRIVACY_BOOT_SCRIPT } from "./analytics/url-privacy";
import { type AssetsFetcher, inlineStylesheets } from "./inline-stylesheet";
import { FEED_VIEW_BOOT_SCRIPT } from "./prefs";
import { SKIN_BOOT_SCRIPT } from "./skin";

const HEAD_START = /<head[\s>]/i;
const HEAD_END = new TextEncoder().encode("</head>");

export function withBootScriptFirst(html: string): string {
  const match = HEAD_START.exec(html);
  if (!match) return html;
  return `${html.slice(0, match.index)}<script>${URL_PRIVACY_BOOT_SCRIPT}</script><script>${SKIN_BOOT_SCRIPT}</script><script>${FEED_VIEW_BOOT_SCRIPT}</script><script>${AB_SCRIPT}</script><style>${AB_STYLE}</style>${html.slice(match.index)}`;
}

function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(
    chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  );
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function indexOfHeadEnd(bytes: Uint8Array): number {
  const last = bytes.byteLength - HEAD_END.byteLength;
  for (let i = bytes.indexOf(HEAD_END[0]); i !== -1 && i <= last; ) {
    if (HEAD_END.every((b, j) => bytes[i + j] === b)) return i;
    i = bytes.indexOf(HEAD_END[0], i + 1);
  }
  return -1;
}

function rewriteHeadStream(
  response: Response,
  rewrite: (head: string) => Promise<string>
): Response {
  const type = response.headers.get("Content-Type") ?? "";
  if (!response.body || !type.includes("text/html")) return response;

  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  const encoder = new TextEncoder();
  let held: Uint8Array[] = [];
  let heldBytes = 0;
  let tail = new Uint8Array(0);
  let headDone = false;

  const stream = new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      if (headDone) {
        controller.enqueue(chunk);
        return;
      }
      held.push(chunk);
      const window = concat([tail, chunk]);
      const at = indexOfHeadEnd(window);
      if (at === -1) {
        heldBytes += chunk.byteLength;
        tail = window.slice(-(HEAD_END.byteLength - 1));
        return;
      }
      const cut = heldBytes - tail.byteLength + at + HEAD_END.byteLength;
      const bytes = concat(held);
      headDone = true;
      held = [];
      const head = await rewrite(decoder.decode(bytes.subarray(0, cut)));
      controller.enqueue(encoder.encode(head));
      if (cut < bytes.byteLength) controller.enqueue(bytes.subarray(cut));
    },
    flush(controller) {
      if (held.length > 0) controller.enqueue(concat(held));
    },
  });

  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  return new Response(response.body.pipeThrough(stream), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function withSsrHead(
  request: Request,
  response: Response,
  assets: AssetsFetcher | undefined
): Response {
  const path = new URL(request.url).pathname;
  if (path === "/api" || path.startsWith("/api/")) return response;
  const sheets = path === "/" || path === "" ? assets : undefined;
  return rewriteHeadStream(response, async (head) => {
    const first = withBootScriptFirst(head);
    return sheets ? inlineStylesheets(first, sheets) : first;
  });
}
