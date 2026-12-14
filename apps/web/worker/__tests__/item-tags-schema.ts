import { readFileSync } from "node:fs";

/** The item_tags schema, for tests that build their own SQLite tables. */
export const ITEM_TAGS_SQL = readFileSync(
  new URL("../../migrations/0106_item_tags.sql", import.meta.url),
  "utf8"
);
