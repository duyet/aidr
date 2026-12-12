import type { WorkflowRunRow } from "../../lib/system-queries";
import type { Lang } from "../../lib/types";
import { Bar } from "../dither-kit/bar";
import { BarChart } from "../dither-kit/bar-chart";
import type { ChartConfig } from "../dither-kit/chart-context";
import { Grid } from "../dither-kit/grid";
import { Tooltip } from "../dither-kit/tooltip";
import { XAxis } from "../dither-kit/x-axis";
import { YAxis } from "../dither-kit/y-axis";
import {
  formatDurationSec,
  formatSecondsShort,
  runAxisHeading,
  runAxisTime,
} from "./run-format";

interface RunDurationChartProps {
  runs: WorkflowRunRow[];
  emptyLabel: string;
  lang: Lang;
}

const CONFIG: ChartConfig = {
  seconds: { label: "Duration", color: "amber" },
};

function tickLabel(seconds: number): string {
  return seconds < 60 ? `${seconds}s` : `${(seconds / 60).toFixed(1)}m`;
}

function secondsLabel(seconds: number): string {
  return `${Math.round(seconds)}s`;
}

function durationOf(run: WorkflowRunRow): number | null {
  if (!run.started_at || !run.finished_at) return null;
  return formatDurationSec(run.started_at, run.finished_at);
}

export interface DurationRow {
  id: string;
  at: string;
  label: string;
  seconds: number;
}

export function durationRows(
  runs: WorkflowRunRow[],
  lang: Lang
): DurationRow[] {
  return [...runs]
    .reverse()
    .map((run) => ({
      id: run.id,
      at: runAxisHeading(run.started_at, lang),
      label: runAxisTime(run.started_at, lang),
      seconds: durationOf(run),
    }))
    .filter((row): row is DurationRow => row.seconds !== null);
}

export function RunDurationChart({
  runs,
  emptyLabel,
  lang,
}: RunDurationChartProps) {
  const rows = durationRows(runs, lang);

  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  const total = rows.reduce((sum, row) => sum + row.seconds, 0);
  const avg = total / rows.length;
  const peak = rows.reduce((a, b) => (b.seconds > a.seconds ? b : a));

  return (
    <div className="space-y-2">
      <dl
        aria-label="Run duration summary"
        className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[calc(11px*var(--reader-font-size,1))]"
      >
        {(
          [
            ["avg", secondsLabel(avg)],
            ["peak", secondsLabel(peak.seconds)],
            ["total", formatSecondsShort(total)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex items-baseline gap-1">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      <BarChart data={rows} config={CONFIG} className="h-36 w-full">
        <Grid />
        <XAxis dataKey="label" maxTicks={4} />
        <YAxis tickFormatter={tickLabel} />
        <Bar dataKey="seconds" />
        <Tooltip labelKey="at" showTotal valueFormatter={secondsLabel} />
      </BarChart>
    </div>
  );
}
