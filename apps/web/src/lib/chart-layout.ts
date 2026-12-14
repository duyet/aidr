/** Layout maths of the benchmark charts, kept apart from React so it is testable. */

/** The smallest "nice" number (1, 2, 2.5, 5 times a power of ten) at or above `max`. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(max));
  const f = max / pow;
  const step = [1, 2, 2.5, 5, 10].find((s) => f <= s + 1e-9) ?? 10;
  return step * pow;
}

/** Four evenly spaced ticks from 0 to `top`. */
export function linearTicks(top: number, count = 4): number[] {
  return Array.from({ length: count + 1 }, (_, i) => (top * i) / count);
}

/** Ticks of a log axis at 1, 2 and 5 times each power of ten inside [min, max]. */
export function logTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (
    let p = Math.floor(Math.log10(min));
    p <= Math.ceil(Math.log10(max));
    p++
  )
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** p;
      if (v >= min * 0.999 && v <= max * 1.001)
        out.push(Number(v.toPrecision(3)));
    }
  return out;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box, gap = 2) =>
  a.x < b.x + b.w + gap &&
  b.x < a.x + a.w + gap &&
  a.y < b.y + b.h + gap &&
  b.y < a.y + a.h + gap;

export interface LabelSpec {
  id: string;
  /** The dot the label names. */
  x: number;
  y: number;
  /** Rendered width of the text. */
  w: number;
}

export interface PlacedLabel {
  id: string;
  /** Left edge and baseline of the text. */
  x: number;
  y: number;
  anchor: "start" | "end";
  /** A leader line from the dot to the label, when the label sits away from it. */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

const TEXT_H = 12;
const DOT_R = 6;

/**
 * Puts each label beside its dot without covering another label or dot.
 * Labels are placed in the order given (most important first). Each tries
 * right, left, above and below the dot, then farther out with a leader
 * line; a label that fits nowhere is left out (the tooltip and the table
 * carry it), never drawn over another.
 */
export function placeLabels(
  labels: readonly LabelSpec[],
  bounds: Box
): PlacedLabel[] {
  const dots: Box[] = labels.map((l) => ({
    x: l.x - DOT_R,
    y: l.y - DOT_R,
    w: DOT_R * 2,
    h: DOT_R * 2,
  }));
  const taken: Box[] = [];
  const placed: PlacedLabel[] = [];
  const inside = (b: Box) =>
    b.x >= bounds.x &&
    b.y >= bounds.y &&
    b.x + b.w <= bounds.x + bounds.w &&
    b.y + b.h <= bounds.y + bounds.h;
  for (const l of labels) {
    const near = DOT_R + 4;
    const far = DOT_R + 22;
    const candidates: { box: Box; anchor: "start" | "end"; far: boolean }[] =
      [];
    for (const d of [near, far]) {
      const f = d === far;
      candidates.push(
        {
          box: { x: l.x + d, y: l.y - TEXT_H / 2, w: l.w, h: TEXT_H },
          anchor: "start",
          far: f,
        },
        {
          box: { x: l.x - d - l.w, y: l.y - TEXT_H / 2, w: l.w, h: TEXT_H },
          anchor: "end",
          far: f,
        },
        {
          box: { x: l.x - l.w / 2, y: l.y - d - TEXT_H, w: l.w, h: TEXT_H },
          anchor: "start",
          far: f,
        },
        {
          box: { x: l.x - l.w / 2, y: l.y + d, w: l.w, h: TEXT_H },
          anchor: "start",
          far: f,
        },
        {
          box: { x: l.x + d, y: l.y - d - TEXT_H, w: l.w, h: TEXT_H },
          anchor: "start",
          far: f,
        },
        {
          box: { x: l.x - d - l.w, y: l.y + d, w: l.w, h: TEXT_H },
          anchor: "end",
          far: f,
        }
      );
    }
    const pick = candidates.find(
      (c) =>
        inside(c.box) &&
        !taken.some((t) => overlaps(c.box, t)) &&
        !dots.some((d, i) => labels[i].id !== l.id && overlaps(c.box, d, 0))
    );
    if (!pick) continue;
    taken.push(pick.box);
    placed.push({
      id: l.id,
      x: pick.anchor === "start" ? pick.box.x : pick.box.x + pick.box.w,
      y: pick.box.y + TEXT_H - 2,
      anchor: pick.anchor,
      leader: pick.far
        ? {
            x1: l.x,
            y1: l.y,
            x2: Math.min(Math.max(l.x, pick.box.x), pick.box.x + pick.box.w),
            y2: pick.box.y + (pick.box.y > l.y ? 0 : TEXT_H),
          }
        : null,
    });
  }
  return placed;
}

/** Characters of 11px sans text to pixels, close enough to place a label. */
export function textWidth(text: string, size = 11): number {
  return Math.ceil(text.length * size * 0.56);
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
