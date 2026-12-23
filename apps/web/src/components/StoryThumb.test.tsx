/**
 * On the story page a broken publisher image must step to the OG card, then
 * to the site mark, and stay there. Remembering only the latest failure sends
 * the two URLs back and forth, so the placeholder is never what remains.
 * A feed row steps straight to the brand tile, which still zooms into the card.
 *
 * @vitest-environment happy-dom
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORY_THUMB_PLACEHOLDER, StoryThumb } from "./StoryThumb";

// happy-dom calls every picture complete at once; a real one starts loading.
let complete = false;
beforeEach(() => {
  complete = false;
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockImplementation(
    () => complete
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const PUBLISHER = "https://cdn.example.test/stories/launch.jpg";
const ITEM_ID = "abcdef12deadbeef";
const OG = `/api/og/${ITEM_ID}.png?lang=en`;

function srcOf(container: HTMLElement): string {
  const src = container.querySelector("img")?.getAttribute("src");
  if (!src) throw new Error("missing thumb src");
  return src;
}

describe("StoryThumb image errors", () => {
  it("settles on the placeholder after the publisher image and the OG card both fail", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" variant="card" />
    );
    const seen: string[] = [];
    const record = () => {
      const src = srcOf(container);
      seen.push(src);
      return src;
    };
    const fail = () => {
      const img = container.querySelector("img");
      if (!img) throw new Error("missing thumb");
      fireEvent.error(img);
    };

    expect(record()).toBe(PUBLISHER);

    fail();
    expect(record()).toBe(OG);

    fail();
    expect(record()).toBe(STORY_THUMB_PLACEHOLDER);

    fail();
    expect(record()).toBe(STORY_THUMB_PLACEHOLDER);
    expect(seen.filter((src) => src === PUBLISHER)).toEqual([PUBLISHER]);
    expect(seen.filter((src) => src === OG)).toEqual([OG]);
    expect(container.innerHTML).not.toContain(PUBLISHER);
  });

  it("shows the brand tile when the picture failed before React was listening", () => {
    complete = true;
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" variant="row" />
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe(";");
  });

  it("shows the OG card on the story page when the publisher image is missing", () => {
    const { container } = render(
      <StoryThumb src={null} itemId={ITEM_ID} lang="en" variant="card" />
    );
    expect(srcOf(container)).toBe(OG);
    expect(container.innerHTML).not.toContain(STORY_THUMB_PLACEHOLDER);
  });

  it("swaps a broken feed thumb for the brand tile without requesting the OG card", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" />
    );
    const fail = () => {
      const img = container.querySelector("img");
      if (!img) throw new Error("missing thumb");
      fireEvent.error(img);
    };
    fail();
    expect(srcOf(container)).toBe(PUBLISHER);
    fail();
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toContain("/api/og/");
    expect(container.textContent).toBe(";");
  });

  it("still zooms the brand tile into the full story card", () => {
    const { getByRole } = render(
      <StoryThumb src={null} itemId={ITEM_ID} lang="en" />
    );
    expect(document.body.innerHTML).not.toContain(OG);
    fireEvent.click(getByRole("button", { name: "Zoom image" }));
    expect(document.body.innerHTML).toContain(OG);
  });
});

describe("StoryThumb feed resizing", () => {
  const RESIZED = `/api/thumb/${ITEM_ID}?u=${encodeURIComponent(PUBLISHER)}`;

  it("asks /api/thumb for the owning item, then falls back to the publisher URL", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" />
    );
    expect(srcOf(container)).toBe(RESIZED);
    expect(container.querySelector("img")?.getAttribute("width")).toBe("48");

    const img = container.querySelector("img");
    if (!img) throw new Error("missing thumb");
    fireEvent.error(img);
    expect(srcOf(container)).toBe(PUBLISHER);
  });

  it("routes through the item that owns the picture, not the row's first item", () => {
    const { container } = render(
      <StoryThumb
        src={PUBLISHER}
        itemId={ITEM_ID}
        thumbItemId="0123456789abcdef"
        lang="en"
      />
    );
    expect(srcOf(container)).toBe(
      `/api/thumb/0123456789abcdef?u=${encodeURIComponent(PUBLISHER)}`
    );
  });

  it("loads the publisher URL directly when no item vouches for it", () => {
    const { container } = render(<StoryThumb src={PUBLISHER} lang="en" />);
    expect(srcOf(container)).toBe(PUBLISHER);
  });

  it("keeps the card variant on the publisher URL", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" variant="card" />
    );
    expect(srcOf(container)).toBe(PUBLISHER);
  });
});

describe("StoryThumb row variant", () => {
  it("sizes the image from the layout variable and never offers a zoom", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" variant="row" />
    );
    const img = container.querySelector("img");
    expect(img?.className).toContain("size-(--thumb-size)");
    expect(container.querySelector("button")).toBeNull();
    expect(srcOf(container)).toBe(
      `/api/thumb/${ITEM_ID}?u=${encodeURIComponent(PUBLISHER)}`
    );
  });

  it("steps from the resizer to the publisher, then to the sized brand tile", () => {
    const { container } = render(
      <StoryThumb src={PUBLISHER} itemId={ITEM_ID} lang="en" variant="row" />
    );
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(srcOf(container)).toBe(PUBLISHER);
    fireEvent.error(container.querySelector("img") as HTMLImageElement);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("span[aria-hidden]")?.className).toContain(
      "size-(--thumb-size)"
    );
  });

  it("shows the brand tile for a story with no image", () => {
    const { container } = render(
      <StoryThumb src={null} itemId={ITEM_ID} lang="en" variant="row" />
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("span[aria-hidden]")?.className).toContain(
      "size-(--thumb-size)"
    );
    expect(container.querySelector("button")).toBeNull();
  });
});
