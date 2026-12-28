import { Skeleton } from "@aidr/ui";
import type { AnyAbTest } from "../../lib/ab";
import type { AbResult, AbSide, AbVerdict } from "../../lib/ab-result";
import { useSystemData } from "../../lib/use-system-stats";
import { CardData } from "./CardData";
import { ChartCard } from "./ChartCard";
import { API } from "./endpoints";

const TEXT: Record<AnyAbTest, { a: string; b: string; goal: string }> = {
  sentence: {
    a: "Phone brief: headlines only",
    b: "Headline and one sentence",
    goal: "opened a story",
  },
  topics: {
    a: "Topics panel at once",
    b: "After the first opened story",
    goal: "picked a topic",
  },
  weekly: {
    a: "Weekly sign-up on Weeks only",
    b: "Under the home brief too",
    goal: "signed up",
  },
  ios_sentence: {
    a: "iPhone brief: headlines only",
    b: "Headline and one sentence",
    goal: "opened a story",
  },
};

const VERDICT: Record<AbVerdict, string> = {
  collecting: "Still collecting",
  a: "A wins",
  b: "B wins",
  same: "No clear difference",
};

function Side({
  name,
  text,
  side,
}: {
  name: string;
  text: string;
  side: AbSide;
}) {
  const rate =
    side.seen > 0 ? `${((100 * side.goal) / side.seen).toFixed(1)}%` : "–";
  return (
    <p className="flex items-baseline justify-between gap-3">
      <span>
        <span className="font-semibold">{name}</span> {text}
      </span>
      <span className="shrink-0 tabular-nums text-muted-foreground">
        {rate} of {side.seen.toLocaleString("en-US")}
      </span>
    </p>
  );
}

export function AbCard() {
  const state = useSystemData<AbResult[]>(API.ab);
  return (
    <ChartCard
      title="Design tests"
      subtitle="Each browser or iPhone gets A or B at random. Only people are counted."
    >
      <CardData state={state} skeleton={<Skeleton className="h-40 w-full" />}>
        {(results) => (
          <div className="space-y-5 text-xs">
            {results.map((r) => (
              <div key={r.test} className="space-y-1">
                <Side name="A" text={TEXT[r.test].a} side={r.a} />
                <Side name="B" text={TEXT[r.test].b} side={r.b} />
                <p className="text-muted-foreground">
                  {VERDICT[r.verdict]}. Share who {TEXT[r.test].goal}.{" "}
                  {(r.a.seen + r.b.seen).toLocaleString("en-US")} of{" "}
                  {r.people.toLocaleString("en-US")} visitors
                  {r.since ? ` since ${r.since}` : ""}.
                </p>
              </div>
            ))}
          </div>
        )}
      </CardData>
    </ChartCard>
  );
}
