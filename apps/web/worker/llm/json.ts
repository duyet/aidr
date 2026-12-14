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

const KEY_AFTER_RE = /^\s*,\s*"(?:[^"\\]|\\.)*"\s*:/;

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
      const rest = text.slice(i + 1);
      const next = rest.trimStart()[0];
      // A key after the close means the object was closed early: inside a list, `,"key":` is never valid.
      const closesEarly =
        ch === "}" && stack.at(-2) === "]" && KEY_AFTER_RE.test(rest);
      if (stack.at(-1) !== ch || (closesRoot && next === ",") || closesEarly)
        continue;
      stack.pop();
    }
    out += ch;
  }
  return out;
}
