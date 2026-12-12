export const DEFAULT_GA_MEASUREMENT_ID = "G-HXJPPQVYQN";

export function resolveMeasurementId(envId?: string | null): string {
  const trimmed = typeof envId === "string" ? envId.trim() : "";
  return trimmed || DEFAULT_GA_MEASUREMENT_ID;
}

const importMetaEnv =
  typeof import.meta !== "undefined"
    ? ((import.meta as unknown as Record<string, unknown>).env as
        | Record<string, string>
        | undefined)
    : undefined;

export const GA_MEASUREMENT_ID = resolveMeasurementId(
  importMetaEnv?.VITE_MEASUREMENT_ID
);
