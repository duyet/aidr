import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../migrations"
);

type Input = null | number | bigint | string;

/** Every migration on an in-memory SQLite, behind the D1 calls we use. */
export function migratedD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const name of readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(path.join(migrationsDir, name), "utf8"));
  }
  const prepare = (sql: string) => {
    const statement = sqlite.prepare(sql);
    let args: Input[] = [];
    const prepared = {
      bind: (...next: unknown[]) => {
        args = next as Input[];
        return { ...prepared, ...bound([...args]) };
      },
      ...bound(args),
    };
    function bound(values: Input[]) {
      return {
        all: async () => ({ results: statement.all(...values) as unknown[] }),
        first: async () => statement.get(...values) ?? null,
        run: async () => {
          statement.run(...values);
          return { success: true };
        },
      };
    }
    return prepared;
  };
  const db = {
    prepare,
    batch: async (statements: { all: () => Promise<unknown> }[]) => {
      const out = [];
      for (const s of statements) out.push(await s.all());
      return out;
    },
  } as unknown as D1Database;
  return { sqlite, db };
}

export function unit(at: number, lean = 1, other = 0): number[] {
  const v = new Array<number>(768).fill(0);
  v[at] = lean;
  if (other) v[other] = Math.sqrt(1 - lean * lean);
  return v;
}

/** Workers AI stand-in: `vectorFor` maps the text sent to its vector. */
export function fakeAi(vectorFor: (text: string) => number[]) {
  const calls: string[][] = [];
  return {
    calls,
    ai: {
      run: async (_model: string, { input }: { input: string[] }) => {
        calls.push(input);
        return {
          data: input.map((text, index) => ({
            index,
            embedding: vectorFor(text),
          })),
        };
      },
    } as unknown as Ai,
  };
}

export function fakeVectorize(hits: { id: string; score: number }[] = []) {
  const stored = new Map<string, unknown>();
  const queries: unknown[] = [];
  const answer = async (_v: unknown, options: unknown) => {
    queries.push(options);
    return { matches: hits, count: hits.length };
  };
  return {
    stored,
    queries,
    index: {
      query: answer,
      queryById: answer,
      upsert: async (vectors: { id: string }[]) => {
        for (const v of vectors) stored.set(v.id, v);
        return { mutationId: "m" };
      },
      deleteByIds: async (ids: string[]) => {
        for (const id of ids) stored.delete(id);
        return { mutationId: "m" };
      },
    } as unknown as Vectorize,
  };
}
