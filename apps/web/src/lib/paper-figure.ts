/**
 * The one generated visual of a paper (ALGORITHM.md §10e). The model fills
 * typed data, never markup; the web (`PaperFigure.tsx`) and iOS
 * (`PaperFigureView.swift`) draw it natively from the same JSON.
 *
 * - `flow`: a method flow or an architecture, as ordered stages of boxes.
 *   Every arrow joins one stage to the next, so both renderers lay it out in
 *   rows with no graph layout.
 * - `compare`: the paper's method against the baseline it names, row by row.
 */
import type { Lang } from "./types";

export interface FigureNode {
  id: string;
  label: string;
  detail?: string;
}

export interface FigureEdge {
  from: string;
  to: string;
}

export interface FigureRow {
  aspect: string;
  baseline: string;
  method: string;
}

export type PaperFigure =
  | {
      kind: "flow";
      caption: string;
      stages: FigureNode[][];
      edges: FigureEdge[];
    }
  | {
      kind: "compare";
      caption: string;
      baseline: string;
      method: string;
      rows: FigureRow[];
    };

export const FIGURE_LIMITS = {
  stagesMin: 2,
  stagesMax: 5,
  perStageMax: 3,
  nodesMax: 8,
  edgesMax: 12,
  rowsMin: 2,
  rowsMax: 4,
  caption: 160,
  label: 40,
  detail: 90,
  cell: 90,
} as const;

const VI_ALLOWANCE = 1.25;
const ID_RE = /^[a-z][a-z0-9-]{0,23}$/;

type Parsed = { ok: true; figure: PaperFigure } | { ok: false; reason: string };

class FigureError extends Error {}

function text(value: unknown, max: number, field: string): string {
  const out =
    typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!out || out.length > max)
    throw new FigureError(`${field} missing or too long`);
  return out;
}

function optionalText(
  value: unknown,
  max: number,
  field: string
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return text(value, max, field);
}

function list(
  value: unknown,
  min: number,
  max: number,
  field: string
): unknown[] {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    throw new FigureError(field);
  }
  return value;
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new FigureError(field);
  }
  return value as Record<string, unknown>;
}

function readFlow(
  r: Record<string, unknown>,
  cap: (n: number) => number,
  caption: string
): PaperFigure {
  const L = FIGURE_LIMITS;
  const stageOf = new Map<string, number>();
  const stages = list(r.stages, L.stagesMin, L.stagesMax, "stages").map(
    (stage, s) =>
      list(stage, 1, L.perStageMax, "stage size").map((raw) => {
        const n = record(raw, "node");
        const id = typeof n.id === "string" ? n.id : "";
        if (!ID_RE.test(id) || stageOf.has(id))
          throw new FigureError("node id");
        stageOf.set(id, s);
        const node: FigureNode = {
          id,
          label: text(n.label, cap(L.label), "label"),
        };
        const detail = optionalText(n.detail, cap(L.detail), "detail");
        if (detail) node.detail = detail;
        return node;
      })
  );
  if (stageOf.size > L.nodesMax) throw new FigureError("too many nodes");
  const seen = new Set<string>();
  const edges = list(r.edges, 1, L.edgesMax, "edges").map((raw) => {
    const e = record(raw, "edge");
    const from = stageOf.get(String(e.from));
    const to = stageOf.get(String(e.to));
    if (from === undefined || to === undefined || to !== from + 1) {
      throw new FigureError("edge must join one stage to the next");
    }
    const key = `${e.from}>${e.to}`;
    if (seen.has(key)) throw new FigureError("duplicate edge");
    seen.add(key);
    return { from: String(e.from), to: String(e.to) };
  });
  const hasIn = new Set(edges.map((e) => e.to));
  const hasOut = new Set(edges.map((e) => e.from));
  stages.forEach((stage, s) => {
    for (const node of stage) {
      if (s > 0 && !hasIn.has(node.id))
        throw new FigureError("node with no arrow in");
      if (s < stages.length - 1 && !hasOut.has(node.id))
        throw new FigureError("node with no arrow out");
    }
  });
  return { kind: "flow", caption, stages, edges };
}

function readCompare(
  r: Record<string, unknown>,
  cap: (n: number) => number,
  caption: string
): PaperFigure {
  const L = FIGURE_LIMITS;
  const rows = list(r.rows, L.rowsMin, L.rowsMax, "rows").map((raw) => {
    const row = record(raw, "row");
    return {
      aspect: text(row.aspect, cap(L.label), "aspect"),
      baseline: text(row.baseline, cap(L.cell), "cell"),
      method: text(row.method, cap(L.cell), "cell"),
    };
  });
  if (new Set(rows.map((row) => row.aspect)).size !== rows.length) {
    throw new FigureError("duplicate aspect");
  }
  return {
    kind: "compare",
    caption,
    baseline: text(r.baseline, cap(L.label), "baseline"),
    method: text(r.method, cap(L.label), "method"),
    rows,
  };
}

/** Model or stored JSON as a `PaperFigure`, or why it is not one. Shape and
 *  caps only; the number and language checks are the explainer's. */
export function parsePaperFigure(raw: unknown, lang: Lang): Parsed {
  const scale = lang === "vi" ? VI_ALLOWANCE : 1;
  const cap = (n: number) => Math.round(n * scale);
  try {
    const r = record(raw, "missing");
    const caption = text(r.caption, cap(FIGURE_LIMITS.caption), "caption");
    if (r.kind === "flow")
      return { ok: true, figure: readFlow(r, cap, caption) };
    if (r.kind === "compare")
      return { ok: true, figure: readCompare(r, cap, caption) };
    return { ok: false, reason: "kind" };
  } catch (error) {
    if (error instanceof FigureError)
      return { ok: false, reason: error.message };
    throw error;
  }
}

/** Every reader-visible string of the figure, for the number and language checks. */
export function figureText(figure: PaperFigure): string[] {
  if (figure.kind === "flow") {
    return [
      figure.caption,
      ...figure.stages.flat().flatMap((n) => [n.label, n.detail ?? ""]),
    ].filter(Boolean);
  }
  return [
    figure.caption,
    figure.baseline,
    figure.method,
    ...figure.rows.flatMap((r) => [r.aspect, r.baseline, r.method]),
  ];
}
