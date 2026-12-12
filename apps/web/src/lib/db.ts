export type DbReader = Pick<D1Database, "prepare" | "batch">;

export function readSession(db: D1Database): DbReader {
  return typeof db.withSession === "function" ? db.withSession() : db;
}

export function readPrimarySession(db: D1Database): DbReader {
  return typeof db.withSession === "function"
    ? db.withSession("first-primary")
    : db;
}
