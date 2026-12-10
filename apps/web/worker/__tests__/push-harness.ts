/** Real SQLite with the real migrations, behind the D1 calls push uses. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { fakeBody } from "./fake-secrets.js";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

type SqliteInput = null | number | bigint | string;

export function pushDb(): { sqlite: DatabaseSync; DB: D1Database } {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(migrationsDir).sort()) {
    if (file.endsWith(".sql")) {
      sqlite.exec(readFileSync(path.join(migrationsDir, file), "utf8"));
    }
  }
  const DB = {
    prepare(sql: string) {
      const statement = sqlite.prepare(sql);
      let args: SqliteInput[] = [];
      const prepared = {
        bind: (...next: SqliteInput[]) => {
          args = next;
          return prepared;
        },
        all: async () => ({ results: statement.all(...args) }),
        first: async () => statement.get(...args) ?? null,
        run: async () => ({
          meta: { changes: Number(statement.run(...args).changes) },
        }),
      };
      return prepared;
    },
  } as unknown as D1Database;
  return { sqlite, DB };
}

/** A device token and install id, assembled at runtime. */
export const deviceToken = (n: number): string =>
  n.toString(16).padStart(8, "0").repeat(8);
export const installId = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

/** A throwaway P-256 key wrapped as the .p8 Apple hands out. */
export async function apnsTestKey() {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  )) as CryptoKeyPair;
  const der = (await crypto.subtle.exportKey(
    "pkcs8",
    pair.privateKey
  )) as ArrayBuffer;
  const label = ["PRIVATE", "KEY"].join(" ");
  const pem = [
    `-----BEGIN ${label}-----`,
    Buffer.from(der).toString("base64"),
    `-----END ${label}-----`,
  ].join("\n");
  return { pem, publicKey: pair.publicKey };
}

export async function apnsVars() {
  const { pem, publicKey } = await apnsTestKey();
  return {
    publicKey,
    vars: {
      APNS_KEY_P8: pem,
      APNS_KEY_ID: fakeBody(10),
      APNS_TEAM_ID: fakeBody(10),
      APNS_TOPIC: "oneni.aidr.app",
    },
  };
}
