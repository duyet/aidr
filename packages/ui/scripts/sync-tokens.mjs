import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const uiRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const extension = join(uiRoot, "../../apps/extension");

const copies = [
  ["tokens.css", "css/tokens.css"],
  ["themes/newspaper.css", "css/newspaper.css"],
  [
    "../../apps/web/src/fonts/newspaper/playfair-display-latin.woff2",
    "fonts/playfair-display-latin.woff2",
  ],
  [
    "../../apps/web/src/fonts/newspaper/playfair-display-vietnamese.woff2",
    "fonts/playfair-display-vietnamese.woff2",
  ],
];
for (const [from, to] of copies) {
  const dest = join(extension, to);
  copyFileSync(join(uiRoot, from), dest);
  console.log(`synced ${from} -> ${dest}`);
}
