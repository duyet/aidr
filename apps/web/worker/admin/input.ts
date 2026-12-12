export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function fields(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export async function readJsonBody(
  request: Request
): Promise<{ body: unknown } | { error: string }> {
  try {
    return { body: await request.json() };
  } catch {
    return { error: "invalid JSON body" };
  }
}

export async function readOptionalJsonObject(
  request: Request
): Promise<{ body: Record<string, unknown> } | { error: string }> {
  const text = await request.text();
  if (!text.trim()) return { body: {} };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed)) return { error: "body must be a JSON object" };
    return { body: parsed };
  } catch {
    return { error: "invalid JSON body" };
  }
}
