import { useEffect, useState } from "react";
import { fetchJson, getCachedJson } from "./client-cache";

const SYSTEM_TTL_MS = 30_000;
const MODELS_TTL_MS = 60 * 60 * 1000;
const ACCOUNTS_TTL_MS = 5 * 60 * 1000;
const AUDIENCE_TTL_MS = 5 * 60 * 1000;

const LONG_TTL_PATHS: Record<string, number> = {
  "/api/system/models": MODELS_TTL_MS,
  "/api/system/accounts": ACCOUNTS_TTL_MS,
  "/api/system/audience": AUDIENCE_TTL_MS,
  "/api/system/trends": AUDIENCE_TTL_MS,
};

export interface SystemDataState<T> {
  data: T | null;
  error: boolean;
}

export function useSystemData<T>(path: string): SystemDataState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    const ttl = LONG_TTL_PATHS[path] ?? SYSTEM_TTL_MS;
    const cached = getCachedJson<T>(path, ttl);
    if (cached !== null) setData(cached);
    fetchJson<T>(path).then((res) => {
      if (cancelled) return;
      if (res === null) setError(true);
      else setData(res);
    });
    return () => {
      cancelled = true;
    };
  }, [path]);

  return { data, error };
}
