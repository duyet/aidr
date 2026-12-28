import { AB_TESTS, type AbVariant, type AnyAbTest, IOS_AB_TESTS } from "./ab";
import type { DbReader } from "./db";

export interface AbSide {
  seen: number;
  goal: number;
}

export type AbVerdict = "collecting" | "a" | "b" | "same";

export interface AbResult {
  test: AnyAbTest;
  people: number;
  since: string | null;
  a: AbSide;
  b: AbSide;
  verdict: AbVerdict;
}

/**
 * No winner before each version has its half of the planned visitors. After
 * that, a difference counts when it clears 95% in a two-proportion test.
 */
export function abVerdict(a: AbSide, b: AbSide, people: number): AbVerdict {
  if (Math.min(a.seen, b.seen) < people / 2) return "collecting";
  const pooled = (a.goal + b.goal) / (a.seen + b.seen);
  const error = Math.sqrt(pooled * (1 - pooled) * (1 / a.seen + 1 / b.seen));
  const z = error > 0 ? (b.goal / b.seen - a.goal / a.seen) / error : 0;
  if (Math.abs(z) < 1.96) return "same";
  return z > 0 ? "b" : "a";
}

const ALL = { ...AB_TESTS, ...IOS_AB_TESTS };

export async function loadAbResults(db: DbReader): Promise<AbResult[]> {
  const { results } = await db
    .prepare(
      `SELECT test, variant, event, SUM(count) AS total, MIN(day) AS since
       FROM ab_counts GROUP BY test, variant, event`
    )
    .all<{
      test: string;
      variant: AbVariant;
      event: keyof AbSide;
      total: number;
      since: string;
    }>();
  return (Object.keys(ALL) as AnyAbTest[]).map((test) => {
    const rows = results.filter((row) => row.test === test);
    const side = (variant: AbVariant): AbSide => {
      const total = (event: keyof AbSide) =>
        rows.find((r) => r.variant === variant && r.event === event)?.total ??
        0;
      return { seen: total("seen"), goal: total("goal") };
    };
    const { people } = ALL[test];
    const [a, b] = [side("a"), side("b")];
    return {
      test,
      people,
      since: rows.map((r) => r.since).sort()[0] ?? null,
      a,
      b,
      verdict: abVerdict(a, b, people),
    };
  });
}
