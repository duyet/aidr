/**
 * The title and description of a model's page, written only from what the page
 * holds: a model with no score never promises benchmarks.
 */
import { defsById, formatAsOf, formatScore } from "./benchmark-format";
import type { ModelDetail } from "./model-detail";
import { modelSpecs } from "./model-releases";
import type { Lang } from "./types";

type HeadDetail = Pick<ModelDetail, "model" | "release" | "benchmark_defs">;

export function modelHeadTitle(
  { model, release }: HeadDetail,
  lang: Lang
): string {
  const vi = lang === "vi";
  const has = [
    modelSpecs(model, lang).length > 0 ? (vi ? "thông số" : "specs") : null,
    model.scores.length > 0 ? (vi ? "benchmark" : "benchmarks") : null,
  ].filter(Boolean);
  const name = `${model.name} ${vi ? "của" : "by"} ${release.org}`;
  return has.length > 0
    ? `${name}: ${has.join(vi ? ", " : " and ")} | AI;DR`
    : `${name} | AI;DR`;
}

function scoreLine(
  { model, benchmark_defs }: HeadDetail,
  lang: Lang
): string | null {
  const defs = defsById(benchmark_defs);
  const top =
    model.scores.find((score) => defs.get(score.benchmark)?.leaderboard) ??
    model.scores[0];
  const def = top && defs.get(top.benchmark);
  if (!def) return null;
  const score = `${def.label} ${formatScore(top.value, def.unit)}`;
  const count = model.scores.length;
  if (lang === "vi")
    return count === 1
      ? `Điểm benchmark: ${score}.`
      : `${count} điểm benchmark, trong đó ${score}.`;
  return count === 1
    ? `Benchmark score: ${score}.`
    : `${count} benchmark scores, including ${score}.`;
}

export function modelHeadDescription(detail: HeadDetail, lang: Lang): string {
  const { model, release } = detail;
  const vi = lang === "vi";
  const day = formatAsOf(release.date, lang);
  const specs = [
    model.kind === "open-weight" ? (vi ? "Trọng số mở" : "Open weights") : null,
    ...modelSpecs(model, lang),
  ].filter(Boolean);
  const stories = release.stories.length;
  return [
    vi
      ? `${model.name} của ${release.org}, phát hành ${day}.`
      : `${model.name} by ${release.org}, released ${day}.`,
    specs.length > 0 ? `${specs.join(", ")}.` : null,
    scoreLine(detail, lang),
    stories === 0
      ? null
      : vi
        ? `${stories} tin liên quan trên AI;DR.`
        : `${stories} related ${stories === 1 ? "story" : "stories"} on AI;DR.`,
  ]
    .filter(Boolean)
    .join(" ");
}
