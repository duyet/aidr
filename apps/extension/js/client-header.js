export const CLIENT_HEADER = "X-AIDR-Client";

const MANIFEST_VERSION = /^\d{1,5}(\.\d{1,5}){1,3}$/;

/** @returns {Record<string, string>} Empty when there is no manifest version. */
export function clientHeaders() {
  try {
    const version = globalThis.chrome?.runtime?.getManifest?.()?.version;
    if (typeof version === "string" && MANIFEST_VERSION.test(version)) {
      return { [CLIENT_HEADER]: `extension/${version}` };
    }
  } catch {}
  return {};
}
