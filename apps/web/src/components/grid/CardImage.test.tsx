/** @vitest-environment happy-dom */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CardImage } from "./CardImage";

afterEach(cleanup);

const show = (src: string | null) =>
  render(<CardImage src={src} category="Chips" className="w-10" />).container;

describe("CardImage", () => {
  it("draws the topic glyph, never the share card, for a story with no picture", () => {
    const box = show(null);
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector("svg.lucide-cpu")).not.toBeNull();
  });

  it("falls back to the glyph when the picture is dead", () => {
    const box = show("https://img.example/gone.jpg");
    const img = box.querySelector("img");
    if (!img) throw new Error("missing picture");
    fireEvent.error(img);
    expect(box.querySelector("img")).toBeNull();
    expect(box.querySelector("svg.lucide-cpu")).not.toBeNull();
  });
});
