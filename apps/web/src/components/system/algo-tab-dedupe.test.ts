import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const read = (f: string) => readFileSync(join(here, f), "utf8");

describe("algo tab model chains", () => {
  it("renders the four chains in exactly one place on the tab", () => {
    const algo = read("AlgoTab.tsx");
    for (const key of ["scoring", "translation", "tldr", "decisions"]) {
      expect(algo, key).not.toContain(`.${key}`);
      expect(algo, key).not.toContain(`: models.${key}`);
      expect(algo, key).not.toContain(`models.${key}`);
    }
    expect(algo).not.toContain("anyrouterModelUrl");
    expect(algo).not.toContain("API.overview");
    expect(algo).not.toContain("models.scoring");
    expect(algo).toContain("API.sources");
    expect(algo.match(/useSystemData</g)).toHaveLength(1);
    expect(algo).toContain("ANYROUTER_URL");
    expect(read("../../lib/site.ts")).toContain(
      'ANYROUTER_URL = "https://anyrouter.dev/?ref=aidr.today"'
    );
  });

  it("keeps the chains rendered in the Ranking card", () => {
    const explainer = read("RankingExplainer.tsx");
    for (const key of ["scoring", "translation", "tldr", "decisions"]) {
      expect(explainer, key).toContain(`models.${key}`);
    }
    expect(explainer.match(/<ModelChain /g)).toHaveLength(4);
  });

  it("keeps the ranking formula intact while compacting the layout", () => {
    const explainer = read("RankingExplainer.tsx");
    expect(explainer).toContain("GITHUB_ALGORITHM_URL");
    expect(explainer).toContain("min(sourceCount,");
    expect(explainer).not.toContain("Separator");
  });
});

describe("data tab spacing", () => {
  const panels = [
    "OverviewTab.tsx",
    "ContentTab.tsx",
    "RunsTab.tsx",
    "SourcesTab.tsx",
    "LlmTab.tsx",
    "AlgoTab.tsx",
  ];

  it("gives every tab body the same gap below the strip", () => {
    for (const file of panels) {
      const src = read(file);
      expect(src, file).toContain("TAB_PANEL");
      expect(src, file).not.toMatch(/TabsContent[^>]*className="[^"]*mt-0/);
    }
  });

  it("keeps the spacing in one shared module", () => {
    expect(read("tab-spacing.ts")).toContain("export const TAB_PANEL");
    expect(read("SystemPage.tsx")).toContain("TAB_PANEL");
  });

  it("renders the strip as chips with no rule under it", () => {
    const route = read("SystemPage.tsx");
    const tokens = (re: RegExp) => route.match(re)?.[1].split(/\s+/) ?? [];

    const list = tokens(/<TabsList[\s\S]*?className="([^"]*)"/);
    expect(list).toEqual(expect.arrayContaining(["bg-transparent", "p-0"]));
    expect(list.some((t) => t.startsWith("border"))).toBe(false);
    expect(
      list.some((t) => t.startsWith("rounded-") && t !== "rounded-none")
    ).toBe(false);

    const trigger = tokens(/const TAB_TRIGGER = "([^"]*)"/);
    expect(trigger).toEqual(["chip"]);
  });
});
