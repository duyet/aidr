import type { Env } from "../../types.js";

export async function writeAudit(
  env: Env,
  action: string,
  detail?: string,
  actor?: string | null
): Promise<void> {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit (ts, action, detail, actor) VALUES (?, ?, ?, ?)"
    )
      .bind(Date.now(), action, detail ?? null, actor ?? null)
      .run();
  } catch {}
}

export interface HandlerError {
  error: string;
  status?: number;
}

export function isHandlerError(value: unknown): value is HandlerError {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as { error: unknown }).error === "string"
  );
}

export function operationRunId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
