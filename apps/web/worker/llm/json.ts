/**
 * Scans backward from the last `}` to find its matching `{` by brace-depth
 * counting, returning the last complete top-level JSON object in `text`.
 * Used to salvage a JSON answer that a reasoning model tacked onto the end
 * of its `message.reasoning` instead of `message.content`.
 */
export function extractLastJsonObject(text: string): string | null {
  const end = text.lastIndexOf("}");
  if (end === -1) return null;
  let depth = 0;
  for (let i = end; i >= 0; i--) {
    if (text[i] === "}") depth++;
    else if (text[i] === "{") {
      depth--;
      if (depth === 0) return text.slice(i, end + 1);
    }
  }
  return null;
}

/**
 * Strips ```json fences and parses. If there's no fence, some models still
 * wrap the JSON in prose ("Here's the result: {...}") despite json mode;
 * fall back to extracting the outermost {...} or [...] block. Throws if
 * nothing parseable is found.
 */
export function parseJson<T>(raw: string): T {
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    text = fenced[1].trim();
  } else {
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
    if (start >= 0 && end > start) {
      text = text.slice(start, end + 1);
    }
  }
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    const repaired = dropStrayClosers(text);
    if (repaired === text) throw error;
    return JSON.parse(repaired) as T;
  }
}

/**
 * Laguna S 2.1 (serves translate and TL;DR) often emits one stray
 * closer: a trailing `]` after the root object, or a `}` that ends the root
 * before `,"bullets_vi":[...]` (probe 2026-10-01). A plain parse then drops
 * the batch, or keeps only bullets_en and the VI digest falls back to
 * titles. Only closers that cannot belong (wrong type, nothing open, or
 * closing the root while a `,` follows) are removed; strings are skipped.
 */
function dropStrayClosers(text: string): string {
  const stack: string[] = [];
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") {
        out += text[++i] ?? "";
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if (ch === "}" || ch === "]") {
      const closesRoot = stack.length === 1;
      const next = text.slice(i + 1).trimStart()[0];
      if (stack.at(-1) !== ch || (closesRoot && next === ",")) continue;
      stack.pop();
    }
    out += ch;
  }
  return out;
}
