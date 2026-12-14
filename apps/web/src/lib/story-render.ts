import { STORY_RENDER_HEADER } from "./edge-cache-window";

/** Set at build time by vite.config.ts from scripts/story-render-version.ts. */
export const STORY_RENDER_VERSION: string =
  import.meta.env.VITE_AIDR_STORY_RENDER ?? "";

export function withStoryRender(response: Response): Response {
  if (!STORY_RENDER_VERSION || response.status !== 200) return response;
  const out = new Response(response.body, response);
  out.headers.set(STORY_RENDER_HEADER, STORY_RENDER_VERSION);
  return out;
}
