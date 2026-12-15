import { SITE_URL } from "./site";

export const EXTENSION_VERSION = "0.1.31"; // x-release-please-version
export const EXTENSION_STORE_URL =
  "https://chromewebstore.google.com/detail/aidr/cagjehdlblcobkghgbbilnpefelbmpcg";

const EXTENSION_PRIVACY_PATH = "/privacy";
export const EXTENSION_PRIVACY_URL = `${SITE_URL}${EXTENSION_PRIVACY_PATH}`;
const EXTENSION_HOMEPAGE_PATH = "/subscribe";
const EXTENSION_HOMEPAGE_URL = `${SITE_URL}${EXTENSION_HOMEPAGE_PATH}`;

export function extensionReleasePayload() {
  return {
    name: "aidr",
    version: EXTENSION_VERSION,
    homepage: EXTENSION_HOMEPAGE_URL,
    privacy: EXTENSION_PRIVACY_URL,
    store: EXTENSION_STORE_URL,
    autoUpdate: "chrome-web-store",
  };
}
