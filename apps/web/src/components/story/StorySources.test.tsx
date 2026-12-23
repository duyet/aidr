/** @vitest-environment happy-dom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ItemSource } from "../../lib/types";
import { StorySources } from "./StorySources";

const { trackMock, readMock } = vi.hoisted(() => ({
  trackMock: vi.fn(),
  readMock: vi.fn(),
}));

vi.mock("../../lib/analytics/track", () => ({ track: trackMock }));
vi.mock("../../lib/analytics/reads", () => ({ recordRead: readMock }));

afterEach(() => {
  cleanup();
  trackMock.mockReset();
  readMock.mockReset();
});

const source = {
  kind: "source",
  author: "Anthropic",
  posted_at: 1_789_000_000,
  quote: "A compact excerpt that can wrap without separating its metadata.",
  url: "https://www.anthropic.com/news/example",
} satisfies ItemSource;

function renderSources(sources: ItemSource[], lang: "en" | "vi" = "vi") {
  return render(
    <StorySources sources={sources} lang={lang} itemId="story-123" />
  );
}

const emptyRow = (kind = "source") => ({ kind }) as unknown as ItemSource;

describe("StorySources", () => {
  it("keeps outbound links real, labeled, keyboard-focusable, and tracked", () => {
    renderSources([source], "en");

    const link = screen.getByRole("link", {
      name: "Open source: anthropic.com",
    });

    expect(link.getAttribute("href")).toBe(
      "https://www.anthropic.com/news/example"
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.className).toContain("focus-visible:outline-2");

    link.focus();
    expect(document.activeElement).toBe(link);

    fireEvent.click(link);
    expect(trackMock).toHaveBeenCalledExactlyOnceWith("source_click", {
      item_id: "story-123",
      placement: "sources",
    });
    expect(readMock).toHaveBeenCalledExactlyOnceWith("story-123", "outbound");
  });

  it("keeps metadata but omits unsafe source URLs", () => {
    const { container } = renderSources([
      {
        kind: "support",
        author: "Unsafe publisher",
        posted_at: null,
        quote: "Still useful context",
        url: "javascript:alert('nope')",
      },
      {
        kind: "source",
        author: "Data URL publisher",
        posted_at: null,
        quote: null,
        url: "data:text/html,nope",
      },
    ]);

    expect(screen.queryByRole("link")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(screen.getByText("Unsafe publisher")).toBeTruthy();
    expect(container.textContent).toContain("Still useful context");
    expect(screen.getByText("Data URL publisher")).toBeTruthy();
  });

  it("does not render an empty section", () => {
    const { container } = renderSources([]);
    expect(container.firstChild).toBeNull();
  });

  it("renders a localized empty state instead of a lone role label", () => {
    const { container } = renderSources([emptyRow("source")], "vi");
    const section = screen.getByRole("region", { name: "Nguồn chính" });

    expect(section.tagName).toBe("SECTION");
    expect(container.textContent).toContain(
      "Chưa có thông tin chi tiết về nguồn."
    );
    expect(screen.queryByText("SOURCE")).toBeNull();
    expect(within(section).queryByRole("list")).toBeNull();
    expect(container.querySelector("[data-source-meta-unit]")).toBeNull();
  });

  it("renders the English empty state for metadata-empty rows", () => {
    renderSources([emptyRow("source")], "en");
    const section = screen.getByRole("region", { name: "Key sources" });
    expect(section.textContent).toContain(
      "No source details are available yet."
    );
    expect(within(section).queryByRole("list")).toBeNull();
  });

  it("skips metadata-empty rows while keeping the list accessible", () => {
    renderSources(
      [emptyRow("discussion"), source, emptyRow("source"), emptyRow("support")],
      "en"
    );

    const section = screen.getByRole("region", { name: "Key sources" });
    const list = within(section).getByRole("list");
    const rows = within(list).getAllByRole("listitem");

    expect(list.tagName).toBe("OL");
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Anthropic");
    expect(screen.queryByText("DISCUSSION")).toBeNull();
    expect(screen.queryByText("SUPPORT")).toBeNull();
    expect(
      screen.getByRole("link", { name: "Open source: anthropic.com" })
    ).toBeTruthy();
  });

  it("treats an unsafe-URL-only row as metadata-empty", () => {
    const { container } = renderSources(
      [
        {
          kind: "support",
          author: null,
          posted_at: null,
          quote: null,
          url: "javascript:alert('nope')",
        },
      ],
      "en"
    );

    expect(container.textContent).toContain(
      "No source details are available yet."
    );
    expect(screen.queryByText("SUPPORT")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("treats a zero timestamp as absent rather than content", () => {
    const { container } = renderSources(
      [{ kind: "source", author: null, posted_at: 0, quote: null, url: null }],
      "en"
    );

    expect(container.querySelector("time")).toBeNull();
    expect(screen.queryByText("SOURCE")).toBeNull();
    expect(container.textContent).toContain(
      "No source details are available yet."
    );
  });

  it("never renders a lone role label for a zero-timestamp row in a list", () => {
    renderSources(
      [
        { kind: "source", author: null, posted_at: 0, quote: null, url: null },
        { kind: "support", author: null, posted_at: 0, quote: null, url: null },
        source,
      ],
      "en"
    );

    const section = screen.getByRole("region", { name: "Key sources" });
    const rows = within(section).getAllByRole("listitem");

    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("Anthropic");
    const labels = within(section)
      .getAllByText(/^(SOURCE|SUPPORT|THẢO LUẬN|DISCUSSION)$/)
      .filter((el) => (el.parentElement?.textContent ?? "") === el.textContent);
    expect(labels).toHaveLength(0);
  });

  it("keeps a real timestamp rendered next to its author", () => {
    renderSources([{ ...source, posted_at: 1 }], "en");

    const time = document.querySelector("time");
    expect(time).toBeTruthy();
    expect(time?.getAttribute("datetime")).toBe(new Date(1000).toISOString());
    expect(screen.getByText("Anthropic")).toBeTruthy();
  });
});
