const GA4_API_BASE = "https://analyticsdata.googleapis.com/v1beta";
const GA4_REPORT_TIMEOUT_MS = 15_000;

interface Ga4DateRange {
  startDate: string;
  endDate: string;
}

export interface RunReportRequest {
  dateRanges: Ga4DateRange[];
  dimensions: { name: string }[];
  metrics: { name: string }[];
  orderBys?: {
    dimension?: { dimensionName: string };
    metric?: { metricName: string };
    desc?: boolean;
  }[];
  limit?: string;
  keepEmptyRows?: boolean;
}

interface Ga4TableRow {
  dimensions: string[];
  metrics: (number | null)[];
}

interface Ga4Table {
  dimensionHeaders: string[];
  metricHeaders: string[];
  rows: Ga4TableRow[];
}

export function ga4RunReportUrl(propertyId: string): string {
  return `${GA4_API_BASE}/properties/${propertyId}:runReport`;
}

export class Ga4ReportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Ga4ReportError";
  }
}

function metricNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function headerNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names: string[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const name = (entry as { name?: unknown }).name;
    if (typeof name === "string" && name) names.push(name);
  }
  return names;
}

export function parseGa4Report(payload: unknown): Ga4Table {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { dimensionHeaders: [], metricHeaders: [], rows: [] };
  }
  const record = payload as Record<string, unknown>;
  const rawRows = Array.isArray(record.rows) ? record.rows : [];

  const rows: Ga4TableRow[] = [];
  for (const raw of rawRows) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const dimensions = Array.isArray(row.dimensionValues)
      ? row.dimensionValues
      : [];
    const metrics = Array.isArray(row.metricValues) ? row.metricValues : [];

    const dimValues = dimensions.map((entry) =>
      entry &&
      typeof entry === "object" &&
      typeof (entry as { value?: unknown }).value === "string"
        ? (entry as { value: string }).value
        : ""
    );
    rows.push({
      dimensions: dimValues,
      metrics: metrics.map((entry) =>
        metricNumber(
          entry && typeof entry === "object"
            ? (entry as { value?: unknown }).value
            : null
        )
      ),
    });
  }

  return {
    dimensionHeaders: headerNames(record.dimensionHeaders),
    metricHeaders: headerNames(record.metricHeaders),
    rows,
  };
}

export function ga4DateFromCompact(value: string): string | null {
  if (!/^\d{8}$/.test(value)) return null;
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

export async function runGa4Report(
  propertyId: string,
  accessToken: string,
  request: RunReportRequest,
  fetcher: typeof fetch = fetch
): Promise<Ga4Table> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GA4_REPORT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetcher(ga4RunReportUrl(propertyId), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
  } catch (error) {
    throw new Ga4ReportError(
      error instanceof Error && error.name === "AbortError"
        ? "report request timed out"
        : "report request failed"
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Ga4ReportError(`report request rejected (${response.status})`);
  }
  return parseGa4Report(await response.json().catch(() => null));
}
