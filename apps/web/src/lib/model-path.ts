/**
 * The detail page of one model. A key is `<source>:<org>/<name>` in
 * lowercase letters, digits and `._+-`, each part starting with a letter or digit (`hf:qwen/qwen4-35b-a3b`,
 * `openrouter:openai/gpt-6.3-astra`, `epoch:meta/museember11`), so the page
 * is `/models/<source>/<org>/<name>` and every segment is URL safe as
 * written: no `%2F` for a proxy to rewrite.
 */
const MODEL_KEY = /^[a-z0-9]+:[a-z0-9][a-z0-9._+-]*\/[a-z0-9][a-z0-9._+-]*$/;

export function modelPath(key: string): string {
  return `/models/${key.replace(":", "/")}`;
}

/** The key of a `<source>/<org>/<name>` path rest; null when no key reads that way. */
export function modelKeyFromPath(rest: string): string | null {
  const key = rest.replace("/", ":");
  return MODEL_KEY.test(key) ? key : null;
}
