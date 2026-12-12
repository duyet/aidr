import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LOCAL_KEY_VAR = "ANYROUTER_LOCAL_API_KEY";
export const PROD_KEY_VAR = "ANYROUTER_API_KEY";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function readEnvLocal(file = join(REPO, ".env.local")) {
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

export function resolveLlmKey(env, fileVars = {}) {
  if (env.CI === "true") {
    const key = env[PROD_KEY_VAR];
    return key
      ? { key }
      : {
          error: `${PROD_KEY_VAR} is not set in CI (check the workflow secret)`,
        };
  }
  const key = env[LOCAL_KEY_VAR] || fileVars[LOCAL_KEY_VAR];
  if (key) return { key };
  const hasProd = Boolean(env[PROD_KEY_VAR] || fileVars[PROD_KEY_VAR]);
  return {
    error:
      `${LOCAL_KEY_VAR} is not set. Local scripts must not use the production key${hasProd ? ` (${PROD_KEY_VAR} is present and was ignored)` : ""}: ` +
      `it shares the production AnyRouter quota (#656). Create a second AnyRouter key and put it in .env.local as ${LOCAL_KEY_VAR}=...`,
  };
}

export function videoScriptKey(env, fileVars = {}) {
  const r = resolveLlmKey(env, fileVars);
  if (r.error && env.CI === "true") return { fallback: r.error };
  return r;
}

export function requireLlmKey(env = process.env, fileVars = readEnvLocal()) {
  const r = resolveLlmKey(env, fileVars);
  if (r.error) {
    console.error(`error: ${r.error}`);
    process.exit(1);
  }
  return r.key;
}
