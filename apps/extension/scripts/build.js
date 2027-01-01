import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`@aidr/extension build: ${message}`);
  process.exit(1);
}

const manifestPath = join(root, "manifest.json");
if (!existsSync(manifestPath)) fail("manifest.json missing");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (pkg.version !== manifest.version) {
  fail(
    "package.json version must match manifest.json (release-please extra-files)"
  );
}
if (manifest.manifest_version !== 3) fail("expected Manifest V3");
if (manifest.chrome_url_overrides?.newtab !== "newtab.html") {
  fail("newtab override must be newtab.html");
}
const ALLOWED_PERMISSIONS = new Set(["storage", "alarms"]);
if (!manifest.permissions?.includes("storage")) fail("storage permission");
for (const permission of manifest.permissions || []) {
  if (!ALLOWED_PERMISSIONS.has(permission)) {
    fail(`permission ${permission} is not in the reviewed allowlist`);
  }
}
if (manifest.background?.service_worker !== "js/background.js") {
  fail("background.service_worker must be js/background.js");
}
if (!manifest.host_permissions?.includes("https://aidr.today/*")) {
  fail("host_permissions must include https://aidr.today/*");
}
if (manifest.optional_host_permissions?.includes("https://*/*")) {
  fail("optional_host_permissions must not include https://*/*");
}
const csp = manifest.content_security_policy?.extension_pages || "";
if (!csp.includes("object-src 'self'")) fail("CSP must set object-src 'self'");
const storeFlavor = process.env.AIDR_EXT_STORE === "1";
const optionalHosts = manifest.optional_host_permissions || [];
const localhostIn = (value) =>
  typeof value === "string" &&
  (value.includes("localhost") || value.includes("127.0.0.1"));
if (storeFlavor) {
  if (optionalHosts.length > 0) {
    fail("store flavor must omit optional_host_permissions");
  }
  if (localhostIn(csp)) {
    fail("store flavor CSP must not allow localhost");
  }
} else if (!csp.includes("http://localhost:*")) {
  fail("CSP connect-src must allow http://localhost:*");
}
if (csp.includes("fonts.googleapis.com") || csp.includes("fonts.gstatic.com")) {
  fail("CSP must not allow Google Fonts (system font stack)");
}

const required = [
  "newtab.html",
  "options.html",
  "privacy.html",
  "css/tokens.css",
  "css/newtab.css",
  "js/api.js",
  "js/settings.js",
  "js/newtab.js",
  "js/format.js",
  "js/home-days.js",
  "js/display-story.js",
  "js/options.js",
  "js/i18n.js",
  "js/boot.js",
  "js/settings-panel.js",
  "js/preview-shim.js",
  "js/highlight.js",
  "js/icons.js",
  "js/week.js",
  "js/topic-color.js",
  "js/ref.js",
  "js/read.js",
  "js/site-url.js",
  "js/views-ui.js",
  "js/update.js",
  "js/background.js",
  "js/dialog-link.js",
  "js/story-dialog.js",
  "js/shared/reader-view.js",
  "js/shared/summary-length.js",
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png",
  "icons/icon.svg",
  "icons/thumb-mark.svg",
  "fonts/inter-wght-normal.woff2",
  "fonts/source-serif-4-latin-wght-normal.woff2",
  "fonts/source-serif-4-vietnamese-wght-normal.woff2",
  "_locales/en/messages.json",
  "_locales/vi/messages.json",
];

for (const rel of required) {
  if (!existsSync(join(root, rel))) fail(`missing ${rel}`);
}

if (existsSync(join(root, "wrangler.toml"))) {
  fail("do not add wrangler.toml; this is not a Worker");
}

const stampDir = join(root, "dist");
mkdirSync(stampDir, { recursive: true });
writeFileSync(join(stampDir, ".valid"), "unpacked-ok\n");
console.log("@aidr/extension: unpacked MV3 tree is valid");
