import { type RefObject, useEffect, useRef } from "react"
import type { ChartContextValue } from "./chart-context"
import type { BloomStyle } from "./dither-paint"

export const UNSET = Symbol() as never

export function useLiveRef<T>(value: T): RefObject<T> {
  const ref = useRef(value)
  useEffect(() => {
    ref.current = value
  })
  return ref
}

export function setupCanvasLayers(
  canvas: HTMLCanvasElement | null,
  bloomCanvas: HTMLCanvasElement | null,
  cols: number,
  rows: number
): {
  c: CanvasRenderingContext2D
  bloomCtx: CanvasRenderingContext2D | null
} | null {
  const c = canvas?.getContext("2d")
  if (!canvas || !c || cols <= 0 || rows <= 0) return null
  canvas.width = cols
  canvas.height = rows
  const bloomCtx = bloomCanvas?.getContext("2d") ?? null
  if (bloomCanvas) {
    bloomCanvas.width = cols
    bloomCanvas.height = rows
  }
  return { c, bloomCtx }
}

export function copyBloomFrame(
  bloomCtx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  cols: number,
  rows: number
) {
  bloomCtx.clearRect(0, 0, cols, rows)
  bloomCtx.drawImage(canvas, 0, 0)
}

export function easeToward(
  current: number,
  target: number,
  step: number
): { value: number; moving: boolean } {
  if (Math.abs(current - target) > 0.001) {
    return { value: current + (target - current) * step, moving: true }
  }
  return { value: target, moving: false }
}

export function cartesianPaintSig(s: ChartContextValue) {
  return `${s.stackType}|${s.configKeys
    .map((k) => s.seriesSpecs[k]?.variant ?? "")
    .join(",")}`
}

export function CanvasPair({
  canvasRef,
  bloomRef,
  pos,
  bloom,
}: {
  canvasRef: RefObject<HTMLCanvasElement | null>
  bloomRef: RefObject<HTMLCanvasElement | null>
  pos: { left: number; top: number; width: number; height: number }
  bloom: BloomStyle | null
}) {
  return (
    <>
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute"
        style={{ ...pos, imageRendering: "pixelated" }}
      />
      <canvas
        ref={bloomRef}
        className="pointer-events-none absolute"
        style={{
          ...pos,
          transition: "opacity 220ms ease",
          ...(bloom ?? { opacity: 0 }),
        }}
      />
    </>
  )
}
