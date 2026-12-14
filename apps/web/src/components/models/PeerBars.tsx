import { formatScore, SOURCE_BADGE } from "../../lib/benchmark-format";
import { withLang } from "../../lib/locale-url";
import type { ModelPeers } from "../../lib/model-detail";
import { modelPath } from "../../lib/model-path";
import type { Lang } from "../../lib/types";
import { BENCHMARK_PATH } from "./BenchmarkTable";
import { LabStyle } from "./LabStyle";

/**
 * Where one model stands on a benchmark: the leaders and the model in its
 * place, one bar each in its lab's colour, the model's own bar at full
 * strength. Each peer opens its own page.
 */
export function PeerBars({ peers, lang }: { peers: ModelPeers; lang: Lang }) {
  const vi = lang === "vi";
  const def = peers.benchmark;
  const max = Math.max(...peers.entries.map((e) => e.value), 0);
  return (
    <figure className="m-0">
      <LabStyle colors={peers.lab_colors} />
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-[14px] font-medium text-foreground">
          {def.label}
          <span className="font-normal text-muted-foreground">
            {" · "}
            {SOURCE_BADGE[peers.source][lang]}
          </span>
        </span>
        <a
          href={withLang(
            `${BENCHMARK_PATH}/${def.id}?source=${peers.source}`,
            lang
          )}
          className="text-[13px] text-accent hover:underline"
        >
          {vi ? `Xem cả ${peers.total} model` : `See all ${peers.total} models`}
        </a>
      </figcaption>
      <ol className="mt-2 space-y-0.5">
        {peers.entries.map((e) => (
          <li
            key={e.model.key}
            aria-current={e.self ? "true" : undefined}
            className={`lab-${e.model.lab} grid grid-cols-[2rem_minmax(0,10rem)_minmax(0,1fr)_3.5rem] items-center gap-3 rounded-md px-2 py-1.5 text-[13px] ${
              e.self ? "bg-muted/60" : ""
            }`}
          >
            <span className="tabular-nums text-muted-foreground">
              {e.rank === null ? "–" : `#${e.rank}`}
            </span>
            {e.self ? (
              <span className="truncate font-semibold text-foreground">
                {e.model.name}
              </span>
            ) : (
              <a
                href={withLang(modelPath(e.model.key), lang)}
                className="truncate text-body hover:text-accent hover:underline"
              >
                {e.model.name}
              </a>
            )}
            <span aria-hidden="true" className="h-2 rounded-full bg-muted">
              <span
                className="block h-2 rounded-full bg-[var(--lab)]"
                style={{
                  width: `${max > 0 ? Math.max((e.value / max) * 100, 3) : 0}%`,
                  opacity: e.self ? 1 : 0.45,
                }}
              />
            </span>
            <span
              className={`text-right tabular-nums ${e.self ? "font-semibold text-foreground" : "text-body"}`}
            >
              {formatScore(e.value, def.unit)}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}
