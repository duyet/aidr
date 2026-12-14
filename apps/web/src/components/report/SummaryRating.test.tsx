/** @vitest-environment happy-dom */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { track } from "../../lib/analytics/track";
import { SummaryRating } from "./SummaryRating";

HTMLElement.prototype.showPopover = () => {};
HTMLElement.prototype.hidePopover = () => {};
Element.prototype.getAnimations = () => [];
Element.prototype.checkVisibility = () => true;

vi.mock("../../lib/analytics/track", () => ({ track: vi.fn() }));

const item = {
  id: "abcdef12deadbeef",
  image_url: null,
  summary_lengths_v: 2,
};

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

afterEach(() => {
  cleanup();
  vi.mocked(track).mockClear();
});

describe("SummaryRating", () => {
  it("records an up vote with the length and version, and opens no sheet", async () => {
    render(<SummaryRating item={item} lang="en" length="very_short" />);
    fireEvent.click(screen.getByRole("button", { name: "Useful" }));
    await settle();
    expect(track).toHaveBeenCalledWith("summary_rate", {
      item_id: item.id,
      len: "very_short",
      v: 2,
      vote: "up",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Thanks");
  });

  it("a down vote opens the report sheet with Summary chosen", async () => {
    render(<SummaryRating item={item} lang="en" length="short" />);
    fireEvent.click(screen.getByRole("button", { name: "Not useful" }));
    await settle();
    expect(track).toHaveBeenCalledWith(
      "summary_rate",
      expect.objectContaining({ vote: "down", len: "short" })
    );
    const summary = screen.getByRole("radio", {
      name: "The summary is wrong",
    }) as HTMLInputElement;
    expect(summary.checked).toBe(true);
  });

  it("leaves v out when the story has no version", async () => {
    render(
      <SummaryRating
        item={{ ...item, summary_lengths_v: undefined }}
        lang="vi"
        length="short"
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Hữu ích" }));
    await settle();
    expect(track).toHaveBeenCalledWith("summary_rate", {
      item_id: item.id,
      len: "short",
      vote: "up",
    });
  });

  it("opens the sheet straight away for ?report=1", async () => {
    render(<SummaryRating item={item} lang="en" length="short" openReport />);
    await settle();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
