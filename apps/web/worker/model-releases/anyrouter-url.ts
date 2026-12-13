/**
 * The AnyRouter page of a model, kept apart from the catalog fetch in
 * `anyrouter.ts` so the site's client bundle can import it without the
 * Worker's fetch code.
 */
const MODEL_PAGE = "https://anyrouter.dev/model/";

/** `https://anyrouter.dev/model/openai/gpt-6.3-astra` for an id; null with no id. */
export function anyRouterUrl(id: string | null): string | null {
  if (!id) return null;
  return MODEL_PAGE + id.split("/").map(encodeURIComponent).join("/");
}
