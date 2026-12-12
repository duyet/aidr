import type { WorkflowRunRow } from "../../lib/system-queries";
import type { Lang } from "../../lib/types";
import { Bar } from "../dither-kit/bar";
import { BarChart } from "../dither-kit/bar-chart";
import { BlockLegend } from "../dither-kit/block-legend";
import { Grid } from "../dither-kit/grid";
import type { DitherColor } from "../dither-kit/palette";
import { Tooltip } from "../dither-kit/tooltip";
import { XAxis } from "../dither-kit/x-axis";
import { YAxis } from "../dither-kit/y-axis";
import { runAxisHeading, runAxisTime } from "./run-format";

interface RunOutcomeChartProps {
  runs: WorkflowRunRow[];
  emptyLabel: string;
  lang: Lang;
}

type SeriesKey = "new" | "merged" | "rejected";

const CONFIG: Record<SeriesKey, { label: string; color: DitherColor }> = {
  new: { label: "New", color: "green" },
  merged: { label: "Merged", color: "blue" },
  rejected: { label: "Rejected", color: "red" },
};

const SERIES = Object.keys(CONFIG) as SeriesKey[];

export interface OutcomeRow {
  id: string;
  at: string;
  label: string;
  new: number;
  merged: number;
  rejected: number;
}

export function outcomeRows(runs: WorkflowRunRow[], lang: Lang): OutcomeRow[] {
  return [...runs].reverse().map((run) => ({
    id: run.id,
    at: runAxisHeading(run.started_at, lang),
    label: runAxisTime(run.started_at, lang),
    new: run.stats?.new ?? run.items_new ?? 0,
    merged: run.stats?.merged ?? 0,
    rejected: run.stats?.rejected ?? 0,
  }));
}

export function RunOutcomeChart({
  runs,
  emptyLabel,
  lang,
}: RunOutcomeChartProps) {
  const rows = outcomeRows(runs, lang);

  const totals = rows.reduce(
    (acc, row) => {
      for (const key of SERIES) acc[key] += row[key];
      return acc;
    },
    { new: 0, merged: 0, rejected: 0 }
  );

  if (rows.length === 0 || SERIES.every((key) => totals[key] === 0)) {
    return <p className="text-sm text-muted-foreground">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-2">
      <BarChart
        data={rows}
        config={CONFIG}
        stackType="stacked"
        className="h-36 w-full"
      >
        <Grid />
        <XAxis dataKey="label" maxTicks={4} />
        <YAxis />
        {SERIES.map((key) => (
          <Bar key={key} dataKey={key} />
        ))}
        <Tooltip labelKey="at" showTotal />
      </BarChart>
      <BlockLegend config={CONFIG} values={totals} />
    </div>
  );
}
