import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDanglingDecisions } from "../unmerge/plan.js";

function load(name: string) {
  const raw = JSON.parse(
    readFileSync(
      new URL(`../../scripts/fixtures/${name}/decisions.json`, import.meta.url),
      "utf8"
    )
  ) as { decisions: unknown };
  const parsed = parseDanglingDecisions(raw.decisions);
  if ("error" in parsed) throw new Error(`${name}: ${parsed.error}`);
  return parsed.decisions;
}

describe("dangling decisions fixtures (#797, #793)", () => {
  const base = load("unmerge-797");
  const labelled = load("unmerge-793");

  it("keeps the four intentional holds of the 10-16 apply", () => {
    expect(base.filter((d) => d.decision.kind === "distinct")).toHaveLength(4);
  });

  it("never drops or changes a decision of the base file", () => {
    for (const entry of base) {
      expect(labelled).toContainEqual(entry);
    }
  });

  it("only re-points: no new label publishes a hidden story", () => {
    const known = new Set(base.map((d) => d.mergedId));
    const added = labelled.filter((d) => !known.has(d.mergedId));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((d) => d.decision.kind === "same-as")).toBe(true);
  });
});

describe("unmerge-790 pairs fixture", () => {
  it("points the eed67d86 pair at the live 4228cb91 story, not a republish", () => {
    const raw = JSON.parse(
      readFileSync(
        new URL(
          "../../scripts/fixtures/unmerge-790/pairs.json",
          import.meta.url
        ),
        "utf8"
      )
    ) as { pairs: { mergedId: string; sameAs?: string; distinct?: boolean }[] };
    const pair = raw.pairs.find((p) => p.mergedId.startsWith("eed67d86"));
    expect(pair?.sameAs?.startsWith("4228cb91")).toBe(true);
    expect(pair?.distinct).toBeUndefined();
  });
});
