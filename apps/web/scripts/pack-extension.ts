#!/usr/bin/env tsx
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defaultAidrZipDest,
  defaultExtensionRoot,
  writeAidrZip,
} from "../src/lib/aidr-zip";

const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const result = writeAidrZip({
  root: defaultExtensionRoot(webRoot),
  dest: defaultAidrZipDest(webRoot),
});
console.log(
  `aidr zip: ${result.dest} (${result.files} files, ${result.bytes} bytes)`
);
