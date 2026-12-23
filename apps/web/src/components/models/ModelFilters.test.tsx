import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ModelFilters } from "./ModelFilters";

const base = {
  lang: "en" as const,
  filter: "all" as const,
  ctx: undefined,
  offerContext: true,
  onSelectFilter: vi.fn(),
  onSelectContext: vi.fn(),
  onClear: vi.fn(),
};

describe("ModelFilters", () => {
  it("shows a plain Filters button when nothing is active", () => {
    const html = renderToStaticMarkup(<ModelFilters {...base} />);
    expect(html).toContain("Filters");
    expect(html).not.toContain("Filters (");
  });

  it("shows how many filters are active", () => {
    const html = renderToStaticMarkup(
      <ModelFilters {...base} filter="flagship" ctx="1m" />
    );
    expect(html).toContain('aria-label="Filters (2)"');
  });

  it("localizes the button", () => {
    const html = renderToStaticMarkup(<ModelFilters {...base} lang="vi" />);
    expect(html).toContain("Bộ lọc");
  });
});
