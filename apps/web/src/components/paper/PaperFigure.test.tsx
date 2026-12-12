/** @vitest-environment happy-dom */

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PaperExplainer } from "../../lib/paper";
import type { PaperFigure } from "../../lib/paper-figure";
import { PaperDiagram } from "./PaperDiagram";

const FLOW: PaperFigure = {
  kind: "flow",
  caption: "How CausalViT turns frames into fewer visual tokens.",
  stages: [
    [{ id: "frames", label: "Video frames" }],
    [
      { id: "kda", label: "KDA", detail: "Fixed-size state" },
      { id: "mota", label: "MoTA" },
    ],
    [{ id: "select", label: "PatchSelector" }],
  ],
  edges: [
    { from: "frames", to: "kda" },
    { from: "frames", to: "mota" },
    { from: "kda", to: "select" },
    { from: "mota", to: "select" },
  ],
};

const COMPARE: PaperFigure = {
  kind: "compare",
  caption: "Bộ mã hóa thông thường so với CausalViT.",
  baseline: "Bộ mã hóa thông thường",
  method: "CausalViT",
  rows: [
    { aspect: "Bộ nhớ", baseline: "Tăng theo độ dài video", method: "Cố định" },
    { aspect: "Token", baseline: "Giữ toàn bộ", method: "Bỏ token dư thừa" },
  ],
};

const EXPLAINER: PaperExplainer = {
  tldr: "T",
  problem: "Encoders grow memory.",
  idea: "Use a fixed state.",
  steps: ["Build.", "Pretrain."],
  result: "Faster prefill.",
  limits: "No cost reported.",
};

afterEach(cleanup);

describe("PaperDiagram with a generated figure", () => {
  it("draws every box of a flow and one arrow per edge, and reads the arrows out to screen readers", () => {
    const { container } = render(
      <PaperDiagram explainer={{ ...EXPLAINER, figure: FLOW }} lang="en" />
    );
    expect(screen.getByText("At a glance")).toBeTruthy();
    expect(screen.getByText(FLOW.caption)).toBeTruthy();
    const boxes = [...container.querySelectorAll("[data-node]")].map((n) =>
      n.getAttribute("data-node")
    );
    expect(boxes).toEqual(["frames", "kda", "mota", "select"]);
    const arrows = [...container.querySelectorAll("[data-edge]")].map((n) =>
      n.getAttribute("data-edge")
    );
    expect(arrows.sort()).toEqual(
      FLOW.edges.map((e) => `${e.from}>${e.to}`).sort()
    );
    const frames = container.querySelector(
      '[data-node="frames"]'
    ) as HTMLElement;
    expect(within(frames).getByText(", leads to: KDA, MoTA")).toBeTruthy();
    expect(screen.getByText("Problem")).toBeTruthy();
  });

  it("draws a comparison as a table with Vietnamese headings", () => {
    render(
      <PaperDiagram explainer={{ ...EXPLAINER, figure: COMPARE }} lang="vi" />
    );
    expect(screen.getByText("Sơ đồ nhanh")).toBeTruthy();
    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual([
      "Khía cạnh",
      "Bộ mã hóa thông thường",
      "CausalViT",
    ]);
    expect(
      within(table)
        .getAllByRole("rowheader")
        .map((h) => h.textContent)
    ).toEqual(["Bộ nhớ", "Token"]);
    expect(screen.queryByText("At a glance")).toBeNull();
  });

  it("keeps the five-part diagram alone for papers written before figures", () => {
    const { container } = render(
      <PaperDiagram explainer={EXPLAINER} lang="en" />
    );
    expect(container.querySelector("[data-figure]")).toBeNull();
    expect(screen.getByText("Encoders grow memory.")).toBeTruthy();
  });
});
