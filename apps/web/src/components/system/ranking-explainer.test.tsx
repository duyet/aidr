/** @vitest-environment happy-dom */

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelChains } from "../../lib/system-queries";

afterEach(() => {
  cleanup();
  vi.doUnmock("../../../worker/ranking.js");
  vi.resetModules();
});

const MODELS: ModelChains = {
  scoring: [],
  translation: [],
  tldr: [],
  decisions: [],
};

async function explainerText(): Promise<string> {
  const { RankingExplainer } = await import("./RankingExplainer");
  const { container } = render(<RankingExplainer models={MODELS} />);
  return container.textContent ?? "";
}

describe("RankingExplainer", () => {
  it("prints the constants the ranker uses", async () => {
    const text = await explainerText();
    expect(text).toContain("importance^1.5 / 10^0.5");
    expect(text).toContain("min(engagement × sources, 3.25)");
    expect(text).toContain("exp(−age / 36h)");
    expect(text).toContain("0.6 + 0.4 × (quality / 10)");
    expect(text).toContain("min(sourceCount, 8)");
    expect(text).toContain("Models, Regulation 1.2; Open Source, Agents 1.15");
    expect(text).toContain("Funding 0.85; the rest 1");
    expect(text).toContain("at most ×1.03");
  });

  it("follows a changed ranking constant", async () => {
    vi.resetModules();
    vi.doMock("../../../worker/ranking.js", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../../../worker/ranking.js")>()),
      ENGAGEMENT_BOOST_CAP: 4.5,
      DECAY_TIME_CONSTANT_HOURS: 48,
    }));
    const text = await explainerText();
    expect(text).toContain("min(engagement × sources, 4.5)");
    expect(text).toContain("exp(−age / 48h)");
    expect(text).not.toContain("3.25");
  });
});
