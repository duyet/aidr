/** @vitest-environment happy-dom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SystemReads } from "../../lib/reads-query";
import { useSystemData } from "../../lib/use-system-stats";
import { PostStatsCard } from "./PostStatsCard";

vi.mock("../../lib/use-system-stats", () => ({ useSystemData: vi.fn() }));

const mockUseSystemData = vi.mocked(useSystemData);

afterEach(() => {
  cleanup();
  mockUseSystemData.mockReset();
});

const base: SystemReads = {
  window_days: 28,
  total: 0,
  by_category: [],
  by_channel: [],
  by_kind: [],
  top_stories: [],
  post_stats: [],
};

describe("PostStatsCard", () => {
  it("shows a dash for a metric the platform did not report, never 0 (defect: NULL renders as 0 and reads as no reach)", () => {
    mockUseSystemData.mockReturnValue({
      data: {
        ...base,
        post_stats: [
          {
            channel: "facebook-en",
            posts: [
              {
                ref: "1_a",
                day: "2026-12-12",
                title: "Big story",
                impressions: 1200,
                clicks: null,
                opens: 8,
              },
              {
                ref: "1_b",
                day: "2026-12-12",
                title: null,
                impressions: null,
                clicks: null,
                opens: null,
              },
            ],
          },
        ],
      },
      error: false,
    });
    render(<PostStatsCard />);
    expect(screen.getByText("facebook-en")).toBeTruthy();
    const cells = (text: string) =>
      [
        ...(screen.getByText(text).closest("tr")?.querySelectorAll("td") ?? []),
      ].map((td) => td.textContent);
    expect(cells("Big story")).toEqual(["Big story", "1,200", "–", "8"]);
    expect(cells("1_b")).toEqual(["1_b", "–", "–", "–"]);
  });

  it("shows the empty state before any stats exist", () => {
    mockUseSystemData.mockReturnValue({ data: base, error: false });
    render(<PostStatsCard />);
    expect(screen.getByText(/No post stats recorded yet/)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
