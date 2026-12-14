import { describe, expect, it } from "vitest";
import { linearTicks, logTicks, niceMax, placeLabels } from "./chart-layout";

describe("chart axes", () => {
  it("rounds a maximum up to a tick step readers expect", () => {
    expect(niceMax(96.8)).toBe(100);
    expect(niceMax(1820)).toBe(2000);
    expect(niceMax(0.31)).toBe(0.5);
    expect(niceMax(0)).toBe(1);
  });

  it("splits the axis into even steps from zero", () => {
    expect(linearTicks(100)).toEqual([0, 25, 50, 75, 100]);
  });

  it("puts log ticks at 1, 2 and 5 times a power of ten inside the range", () => {
    expect(logTicks(0.004, 25)).toEqual([
      0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20,
    ]);
  });
});

describe("placeLabels", () => {
  const bounds = { x: 0, y: 0, w: 600, h: 400 };

  it("never lets two labels cover each other, even for dots on one spot", () => {
    const labels = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      x: 300 + (i % 2),
      y: 200,
      w: 80,
    }));
    const placed = placeLabels(labels, bounds);
    const boxes = placed.map((p) => ({
      x: p.anchor === "start" ? p.x : p.x - 80,
      y: p.y - 10,
      w: 80,
      h: 12,
    }));
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const apart =
          a.x + a.w <= b.x ||
          b.x + b.w <= a.x ||
          a.y + a.h <= b.y ||
          b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
  });

  it("drops a label that fits nowhere instead of drawing over another", () => {
    const placed = placeLabels([{ id: "a", x: 20, y: 20, w: 900 }], bounds);
    expect(placed).toEqual([]);
  });

  it("draws a leader line only when the label sits away from its dot", () => {
    const [near] = placeLabels([{ id: "a", x: 100, y: 100, w: 60 }], bounds);
    expect(near.leader).toBeNull();
  });

  it("keeps labels inside the plot", () => {
    const [edge] = placeLabels([{ id: "a", x: 590, y: 100, w: 60 }], bounds);
    expect(edge.anchor).toBe("end");
  });
});
