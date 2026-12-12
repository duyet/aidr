/**
 * Conditional GET for JSON APIs that only change once per 30-minute edition
 * (/api/feed, /api/public, /api/story/:id, /api/week/:week, /date/<day>.md). Polling clients such as the Chrome extension send
 * `If-None-Match` and get an empty 304 instead of the full body; the edge
 * cache can answer revalidations the same way.
 *
 * The tag is a weak SHA-256 of the body, so it changes exactly when the bytes
 * the client would receive change. Only 200 responses get a tag.
 *
 * `volatile` names text the hash skips: a render timestamp differs in every
 * render of the same edition, so with it in the hash a client's tag stopped
 * matching each time the edge stored a new render of unchanged content.
 */
export async function withEtag(
  request: Request,
  response: Response,
  volatile?: RegExp
): Promise<Response> {
  if (response.status !== 200 || request.method !== "GET") return response;
  const body = await response.arrayBuffer();
  const hashed = volatile
    ? new TextEncoder().encode(
        new TextDecoder().decode(body).replace(volatile, "")
      )
    : body;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", hashed));
  let hex = "";
  for (const byte of digest.subarray(0, 16)) {
    hex += byte.toString(16).padStart(2, "0");
  }
  const etag = `W/"${hex}"`;
  const headers = new Headers(response.headers);
  headers.set("ETag", etag);
  if (ifNoneMatchHits(request.headers.get("If-None-Match"), etag)) {
    headers.delete("Content-Length");
    headers.delete("Content-Type");
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status: 200, headers });
}

/** The `updatedAt` render time in the feed and public digest bodies. */
export const RENDER_TIME_FIELD = /"updatedAt":\d+/g;

function ifNoneMatchHits(header: string | null, etag: string): boolean {
  if (!header) return false;
  const opaque = etag.replace(/^W\//, "");
  return header
    .split(",")
    .map((tag) => tag.trim())
    .some((tag) => tag === "*" || tag.replace(/^W\//, "") === opaque);
}
