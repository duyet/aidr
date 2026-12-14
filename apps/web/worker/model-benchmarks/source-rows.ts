/**
 * Epoch AI's benchmark hub (https://epoch.ai/benchmarks, CC BY 4.0) read into
 * source rows: one best score per benchmark and model. The hub ships as one
 * zip of CSV files; only the files the registry names are inflated. Nothing
 * is inferred: a row without a usable score, model or date is left out.
 */
import { unzipSync } from "fflate";
import { csvRecords } from "../model-releases/epoch.js";
import {
  BENCHMARKS,
  type BenchmarkDef,
  type BenchmarkSource,
  beats,
  EPOCH_FILES,
  EPOCH_METADATA_FILE,
} from "./registry.js";

/** One model's best score on one benchmark, as a source states it. Stored in
 *  `benchmark_source_rows`, so a later rematch needs no refetch. */
export interface SourceRow {
  source: Exclude<BenchmarkSource, "card">;
  benchmark: string;
  /** The source's name for the model (Epoch: the model group, `Claude Opus 4.8`). */
  sourceModel: string;
  sourceOrg: string;
  value: number;
  /** YYYY-MM-DD the source measured it. */
  asOf: string;
  url: string | null;
  /** USD per task, when the source gives it (see `EpochColumns.cost`). */
  cost: number | null;
  /** The source's own id of the entry that scored best (`claude-opus-4-8_max`). */
  variant: string;
}

/** The registry's CSV files, read out of the hub zip as text. */
export function unzipEpoch(data: Uint8Array): Map<string, string> {
  const files = unzipSync(data, { filter: (f) => EPOCH_FILES.has(f.name) });
  const decoder = new TextDecoder();
  return new Map(
    Object.entries(files).map(([name, bytes]) => [name, decoder.decode(bytes)])
  );
}

function positive(raw: string | undefined): number | null {
  const n = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}/;

function day(raw: string | undefined): string | null {
  return raw && DAY.test(raw) ? raw.slice(0, 10) : null;
}

function httpUrl(r: Record<string, string>, cols: readonly string[]) {
  for (const col of cols) {
    const first = (r[col] ?? "").split(/\s+/)[0];
    if (/^https?:\/\//.test(first)) return first;
  }
  return null;
}

interface MetaEntry {
  group: string;
  org: string;
  date: string | null;
}

/** `model_metadata.csv`: every model version Epoch scores, with the model
 *  it belongs to (the same name its AI models dataset uses). */
function metadataByVersion(text: string | undefined): Map<string, MetaEntry> {
  const out = new Map<string, MetaEntry>();
  for (const m of csvRecords(text ?? "")) {
    if (m.model_version && m.model_group)
      out.set(m.model_version, {
        group: m.model_group,
        org: m.organization ?? "",
        date: day(m.date),
      });
  }
  return out;
}

/** `gpt-5.5_unknown` and `gpt-5.5_high` are one model at two settings. */
const SETTING_SUFFIX = /_[a-z0-9]+$/i;

function inRange(def: BenchmarkDef, value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    (def.unit !== "pct" || value <= 100.0001)
  );
}

/** Better value wins; then the cheaper known cost, then the smaller variant,
 *  so a rerun picks the same row. */
function better(def: BenchmarkDef, a: SourceRow, b: SourceRow): boolean {
  if (a.value !== b.value) return beats(def, a.value, b.value);
  if (a.cost !== b.cost)
    return a.cost !== null && (b.cost === null || a.cost < b.cost);
  return a.variant < b.variant;
}

function rowsOf(
  def: BenchmarkDef,
  text: string,
  meta: ReadonlyMap<string, MetaEntry>
): SourceRow[] {
  const cols = def.epoch;
  if (!cols) return [];
  const best = new Map<string, SourceRow>();
  for (const r of csvRecords(text)) {
    const id = r[cols.model] ?? "";
    if (!id) continue;
    const known = cols.model === "Model" ? undefined : meta.get(id);
    const sourceModel =
      known?.group ??
      (cols.model === "Model" ? id : id.replace(SETTING_SUFFIX, ""));
    const sourceOrg = (known?.org || r.Organization || "").trim();
    const raw = r[cols.value] ?? "";
    const value = raw === "" ? Number.NaN : Number(raw) * cols.factor;
    const asOf =
      cols.dates.map((c) => day(r[c])).find(Boolean) ??
      known?.date ??
      day(r["Release date"]);
    if (!sourceModel || !asOf || !inRange(def, value)) continue;
    const row: SourceRow = {
      source: "epoch",
      benchmark: def.id,
      sourceModel,
      sourceOrg,
      value: Number(value.toFixed(6)),
      asOf,
      url: httpUrl(r, cols.links),
      cost: positive(cols.cost ? r[cols.cost] : undefined),
      variant: id,
    };
    const key = `${sourceModel}\n${sourceOrg}`;
    const kept = best.get(key);
    if (!kept || better(def, row, kept)) best.set(key, row);
  }
  return [...best.values()];
}

/** Every registry benchmark's best score per model, from the unzipped files.
 *  A benchmark whose file is missing is absent from the result, so the caller
 *  can tell "Epoch dropped it" from "this download lacked it". */
export function epochSourceRows(files: ReadonlyMap<string, string>): {
  rows: SourceRow[];
  read: string[];
} {
  const meta = metadataByVersion(files.get(EPOCH_METADATA_FILE));
  const rows: SourceRow[] = [];
  const read: string[] = [];
  for (const def of BENCHMARKS) {
    const text = def.epoch ? files.get(def.epoch.file) : undefined;
    if (!def.epoch || text === undefined) continue;
    read.push(def.id);
    rows.push(...rowsOf(def, text, meta));
  }
  return { rows, read };
}
