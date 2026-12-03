import { Badge } from "@aidr/ui";
import {
  BREAKING_BOOST,
  BREAKING_IMPORTANCE,
  BREAKING_TIME_CONSTANT_HOURS,
  DECAY_RAMP_START_HOURS,
  DECAY_RAMP_TIME_CONSTANT_HOURS,
  DECAY_TIME_CONSTANT_HOURS,
  ENGAGEMENT_BOOST_CAP,
  IMPORTANCE_EXPONENT,
  LOW_IMPORTANCE_ENGAGEMENT_CAP,
  LOW_IMPORTANCE_THRESHOLD,
  QUALITY_FLOOR,
  QUALITY_WEIGHT,
  READER_VOTE_CAP,
  READER_VOTE_GAIN,
  SOURCE_RANK_CAP,
  SOURCE_RANK_WEIGHT,
  STORY_KIND_WEIGHTS,
} from "../../../worker/ranking.js";
import {
  READ_DAY_CAP,
  READER_READ_HALF,
  READER_READ_MAX_BOOST,
  readFactor,
} from "../../../worker/reads.js";
import { anyrouterModelUrl } from "../../lib/anyrouter";
import { GITHUB_ALGORITHM_PATH, GITHUB_ALGORITHM_URL } from "../../lib/site";
import type { ModelChains } from "../../lib/system-queries";

function Term({ children }: { children: string }) {
  return <span className="font-medium text-foreground">{children}</span>;
}

/** "Models, Regulation 1.2; Open Source, Agents 1.15; ...; the rest 1", read
 *  from the weight table so a new weight reaches the card. */
export function kindWeightsText(): string {
  const byWeight = new Map<number, string[]>();
  for (const [category, weight] of Object.entries(STORY_KIND_WEIGHTS)) {
    if (weight === 1) continue;
    byWeight.set(weight, [...(byWeight.get(weight) ?? []), category]);
  }
  const groups = [...byWeight]
    .sort((a, b) => b[0] - a[0])
    .map(([weight, names]) => `${names.join(", ")} ${weight}`);
  return `${groups.join("; ")}; the rest 1`;
}

interface RankingExplainerProps {
  models: ModelChains;
}

/** Surfaces the live ranking formula and model chains for operators. This is
 *  the single place the chains render on this tab — the AnyRouter card beside
 *  it deliberately repeats nothing. */
export function RankingExplainer({ models }: RankingExplainerProps) {
  return (
    <div className="space-y-2.5 text-sm">
      <p className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-1.5 font-mono text-[calc(11px*var(--reader-font-size,1))] leading-relaxed text-foreground">
        rankScore = importance^{IMPORTANCE_EXPONENT} / 10^
        {IMPORTANCE_EXPONENT - 1} × qualityFactor × decay × min(engagement ×
        sources, {ENGAGEMENT_BOOST_CAP}) × votes × kind × breaking
      </p>
      <ul className="grid gap-x-4 gap-y-1 text-[calc(11px*var(--reader-font-size,1))] leading-relaxed text-muted-foreground sm:grid-cols-2">
        <li>
          <Term>qualityFactor</Term> = {QUALITY_FLOOR} + {QUALITY_WEIGHT} ×
          (quality / 10)
        </li>
        <li>
          <Term>decay</Term> = exp(−age / {DECAY_TIME_CONSTANT_HOURS}h), and
          after {DECAY_RAMP_START_HOURS}h also × exp(−(age −{" "}
          {DECAY_RAMP_START_HOURS}h) / {DECAY_RAMP_TIME_CONSTANT_HOURS}h)
        </li>
        <li>
          <Term>engagement</Term> = 1 + log10(1 + points + 0.5 × comments),
          capped at {LOW_IMPORTANCE_ENGAGEMENT_CAP} when importance &lt;{" "}
          {LOW_IMPORTANCE_THRESHOLD}
        </li>
        <li>
          <Term>sources</Term> = 1 + {SOURCE_RANK_WEIGHT} × (min(sourceCount,{" "}
          {SOURCE_RANK_CAP}) − 1)
        </li>
        <li>
          <Term>votes</Term> = 1 + {READER_VOTE_GAIN} × min(net,{" "}
          {READER_VOTE_CAP}); a net downvote divides by the same amount
        </li>
        <li>
          <Term>reads</Term> = 1 + {READER_READ_MAX_BOOST} × r / (r +{" "}
          {READER_READ_HALF}), r = opens today and yesterday UTC, at most{" "}
          {READ_DAY_CAP} a day; homepage order within a day only, at most ×
          {readFactor(2 * READ_DAY_CAP).toFixed(2)}
        </li>
        <li>
          <Term>kind</Term> = by category: {kindWeightsText()}
        </li>
        <li>
          <Term>breaking</Term> = 1 + {BREAKING_BOOST} × exp(−age /{" "}
          {BREAKING_TIME_CONSTANT_HOURS}h) for importance ≥{" "}
          {BREAKING_IMPORTANCE}
        </li>
      </ul>
      <p className="text-[calc(11px*var(--reader-font-size,1))] leading-relaxed text-muted-foreground">
        Same-story outlets merge first; corroboration lifts rank and trending.
        Full pipeline:{" "}
        <a
          href={GITHUB_ALGORITHM_URL}
          className="font-medium text-accent underline underline-offset-2 hover:no-underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          {GITHUB_ALGORITHM_PATH}
        </a>
      </p>

      <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        <ModelChain label="scoring" chain={models.scoring} />
        <ModelChain label="translation" chain={models.translation} />
        <ModelChain label="tldr" chain={models.tldr} />
        <ModelChain label="decisions" chain={models.decisions} />
      </div>
    </div>
  );
}

function ModelChain({ label, chain }: { label: string; chain: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-20 shrink-0 text-xs font-medium text-muted-foreground">
        {label}
      </span>
      {chain.length === 0 ? (
        <span className="font-mono text-xs text-muted-foreground">—</span>
      ) : (
        chain.map((model, i) => (
          <span
            key={`${label}-${model}-${i}`}
            className="inline-flex items-center gap-1"
          >
            {i > 0 ? (
              <span className="text-xs text-muted-foreground" aria-hidden>
                →
              </span>
            ) : null}
            <a
              href={anyrouterModelUrl(model)}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title={`Open ${model} on AnyRouter`}
            >
              <Badge
                variant="outline"
                className="font-mono text-[calc(10px*var(--reader-font-size,1))] font-normal transition-colors hover:border-accent hover:text-accent"
              >
                {model}
              </Badge>
            </a>
          </span>
        ))
      )}
    </div>
  );
}
