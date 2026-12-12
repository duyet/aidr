import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSourceMigrationSql } from "../worker/sources/catalog.js";

const FILE_NAME = "0027_source_registry.sql";

const outPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
  FILE_NAME
);

const sql = buildSourceMigrationSql({ fileName: FILE_NAME });

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(outPath, "utf8");
  } catch {
    console.error(
      `missing ${FILE_NAME}; run pnpm --filter @aidr/web run gen:source-migration`
    );
    process.exit(1);
  }
  if (current !== sql) {
    console.error(
      `${FILE_NAME} is out of date with worker/sources/catalog.ts.\n` +
        "Run: pnpm --filter @aidr/web run gen:source-migration"
    );
    process.exit(1);
  }
  console.log(`${FILE_NAME} matches the registry.`);
} else {
  writeFileSync(outPath, sql);
  console.log(`wrote ${FILE_NAME}`);
}
