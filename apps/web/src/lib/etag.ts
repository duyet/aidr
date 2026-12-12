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

export const RENDER_TIME_FIELD = /"updatedAt":\d+/g;

function ifNoneMatchHits(header: string | null, etag: string): boolean {
  if (!header) return false;
  const opaque = etag.replace(/^W\//, "");
  return header
    .split(",")
    .map((tag) => tag.trim())
    .some((tag) => tag === "*" || tag.replace(/^W\//, "") === opaque);
}
