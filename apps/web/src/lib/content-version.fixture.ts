import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** A D1 stand-in over SQLite that holds only migration 0097's table. */
export function contentVersionDb(migrated = true): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  if (migrated) {
    sqlite.exec(
      readFileSync(
        new URL("../../migrations/0097_content_version.sql", import.meta.url),
        "utf8"
      )
    );
  }
  const prepare = (sql: string) => {
    let args: (string | number | null)[] = [];
    const statement = {
      bind(...values: (string | number | null)[]) {
        args = values;
        return statement;
      },
      first: async () => sqlite.prepare(sql).get(...args) ?? null,
      run: async () => {
        sqlite.prepare(sql).run(...args);
        return {};
      },
    };
    return statement;
  };
  return { prepare } as unknown as D1Database;
}
