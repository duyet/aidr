/**
 * Model release history from Epoch AI's "AI models" dataset
 * (https://epoch.ai/data/ai-models, CC BY 4.0, updated daily). The
 * `backfill-models` agent command downloads `all_ai_models.csv`, reads it
 * here and posts the facts to `POST /api/admin/models/backfill`
 * (ALGORITHM.md, "Model releases"). Nothing is inferred: a field the dataset
 * leaves empty stays null.
 */
import { hfReleaseKey, type ModelReleaseFacts } from "./facts.js";
import { labId, modelIdentity } from "./lines.js";

export const EPOCH_CSV_URL = "https://epoch.ai/data/all_ai_models.csv";

/** The credit the dataset's licence asks for, shown wherever history is. */
export const MODEL_HISTORY_CREDIT = {
  name: "Epoch AI",
  url: "https://epoch.ai/data/ai-models",
  license: "CC BY 4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
} as const;

/** Domains of the models the timeline lists; biology, robotics, games and
 *  the like are left out. */
const DOMAINS = new Set([
  "Language",
  "Multimodal",
  "Vision",
  "Video",
  "Image generation",
  "Speech",
  "Audio",
]);

/** A model people can use: weights out, an API, or a hosted product.
 *  Unreleased and limited-access models are left out. */
const USABLE = /^(open weights|api access|hosted access)/i;

/** A quantized or converted build is not a release of its own. */
const DERIVATIVE = /\b(qat|gguf|gptq|awq|int4|int8|fp8|quantized)\b/i;

const HF_REPO_URL = /^https:\/\/huggingface\.co\/([\w.-]+\/[\w.-]+)\/?$/;

/** RFC 4180: quoted fields may hold commas, quotes (`""`) and newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Rows as records keyed by the header row. */
export function csvRecords(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows
    .filter((r) => r.some((v) => v.trim()))
    .map((r) =>
      Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()]))
    );
}

/** The first organization, without a note in brackets. */
function firstOrg(raw: string): string {
  return raw
    .split(",")[0]
    .replace(/\(.*?\)/g, "")
    .trim();
}

function firstUrl(raw: string): string | null {
  return raw.split(/\s+/).find((part) => /^https?:\/\//.test(part)) ?? null;
}

function firstWord(name: string): string {
  return name.toLowerCase().match(/[a-z0-9]+/)?.[0] ?? "";
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Release facts for every Epoch row published on or after `since`
 * (YYYY-MM-DD) that is a language, vision, image, video or audio model
 * people can use, and is either marked notable or an upstream release of a
 * company lab. A fine-tune of another lab's model that Epoch does not mark
 * notable is left out, and so are academic models it does not mark
 * notable and quantized builds.
 */
export function epochReleaseFacts(
  records: readonly Record<string, string>[],
  since: string
): ModelReleaseFacts[] {
  const orgByModel = new Map<string, string>();
  for (const r of records) {
    if (r.Model)
      orgByModel.set(r.Model.toLowerCase(), firstOrg(r.Organization ?? ""));
  }
  const out: ModelReleaseFacts[] = [];
  const seen = new Set<string>();
  for (const r of records) {
    const name = r.Model ?? "";
    const org = firstOrg(r.Organization ?? "");
    const date = r["Publication date"] ?? "";
    if (!name || !org || !DATE_RE.test(date) || date < since) continue;
    const domains = (r.Domain ?? "").split(",").map((d) => d.trim());
    if (!domains.some((d) => DOMAINS.has(d))) continue;
    const access = r["Model accessibility"] ?? "";
    if (!USABLE.test(access) || DERIVATIVE.test(name)) continue;
    const notable =
      Boolean(r["Notability criteria"]) || r["Frontier model"] === "True";
    const base = r["Base model"] ?? "";
    const baseOrg = orgByModel.get(base.toLowerCase());
    const sameLab = baseOrg
      ? labId(baseOrg) === labId(org)
      : firstWord(base) === firstWord(name);
    const baseModel = base && !sameLab ? base : null;
    if (baseModel && !notable) continue;
    const industry = /industry/i.test(r["Organization categorization"] ?? "");
    if (!notable && !industry) continue;
    const link = firstUrl(r.Link ?? "");
    if (!link) continue;
    const hfRepo = link?.match(HF_REPO_URL)?.[1] ?? null;
    const key = hfRepo
      ? hfReleaseKey(hfRepo)
      : `epoch:${modelIdentity(org, name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const params = Number(r.Parameters);
    const openWeights = /^open weights/i.test(access);
    out.push({
      key,
      name,
      org,
      releasedAt: Math.floor(Date.parse(`${date}T12:00:00Z`) / 1000),
      weightsUrl: hfRepo ? `https://huggingface.co/${hfRepo}` : null,
      apiUrl: null,
      license: null,
      params: Number.isFinite(params) && params > 0 ? Math.round(params) : null,
      contextTokens: null,
      priceInPerM: null,
      priceOutPerM: null,
      task:
        domains
          .filter((d) => DOMAINS.has(d))
          .join(", ")
          .toLowerCase() || null,
      paperIds: [],
      benchmarks: [],
      sourceUrl: link,
      openWeights,
      baseModel,
      notable,
      description: null,
      reasoning: null,
    });
  }
  return out;
}
