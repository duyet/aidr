import { adapters } from "../../sources/registry.js";
import type { Env } from "../../types.js";
import { fields } from "../input.js";
import { type HandlerError, writeAudit } from "./common.js";

export async function listSources(env: Env) {
  const { results } = await env.DB.prepare("SELECT * FROM sources").all();
  return results ?? [];
}

/**
 * `type` must be a key in worker/sources/registry.ts's `adapters` export,
 * or 'push' (items arrive via the push API; the fetch step skips it).
 */
export async function upsertSource(
  env: Env,
  id: unknown,
  input: unknown,
  actor: string | null
): Promise<{ ok: true; id: unknown } | HandlerError> {
  if (!id) {
    return { error: "id is required", status: 400 };
  }
  const { name, type, config, enabled } = fields(input);
  if (!name || !type) {
    return { error: "name and type are required", status: 400 };
  }
  const validType = type === "push" || String(type) in adapters;
  if (!validType) {
    return { error: `unknown source type "${type}"`, status: 400 };
  }

  await env.DB.prepare(
    `INSERT INTO sources (id, name, type, config, enabled)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       type = excluded.type,
       config = excluded.config,
       enabled = excluded.enabled`
  )
    .bind(
      id,
      name,
      type,
      JSON.stringify(config ?? {}),
      enabled === false ? 0 : 1
    )
    .run();
  await writeAudit(env, "sources.upsert", String(id), actor);

  return { ok: true, id };
}

export async function deleteSource(
  env: Env,
  id: unknown,
  actor: string | null
): Promise<{ ok: true; id: unknown } | HandlerError> {
  if (!id) {
    return { error: "id is required", status: 400 };
  }
  const result = await env.DB.prepare("DELETE FROM sources WHERE id = ?")
    .bind(id)
    .run();
  if ((result.meta?.changes ?? 0) === 0) {
    return { error: "source not found", status: 404 };
  }
  await writeAudit(env, "sources.delete", String(id), actor);
  return { ok: true, id };
}
