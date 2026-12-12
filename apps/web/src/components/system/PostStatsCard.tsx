import { Skeleton } from "@aidr/ui";
import {
  POST_STATS_PER_CHANNEL,
  type SystemReads,
} from "../../lib/reads-query";
import { useSystemData } from "../../lib/use-system-stats";
import { CardData } from "./CardData";
import { ChartCard } from "./ChartCard";
import { API } from "./endpoints";

const num = (n: number | null) => (n === null ? "–" : n.toLocaleString("en"));

export function PostStatsCard() {
  const state = useSystemData<SystemReads>(API.reads);
  return (
    <ChartCard
      title="Posts by channel"
      subtitle={`Platform reach or views and clicks per post, best ${POST_STATS_PER_CHANNEL} per channel, last 28 days. A dash means the platform did not report it. Opens are first-party.`}
      className="md:col-span-2"
    >
      <CardData state={state} skeleton={<Skeleton className="h-28 w-full" />}>
        {(d) =>
          d.post_stats.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No post stats recorded yet.
            </p>
          ) : (
            <div className="space-y-4">
              {d.post_stats.map((c) => (
                <section key={c.channel}>
                  <h3 className="mb-1 text-xs font-medium text-foreground">
                    {c.channel}
                  </h3>
                  <table className="w-full text-xs">
                    <thead className="text-left text-muted-foreground">
                      <tr>
                        <th className="font-normal">Post</th>
                        <th className="w-16 text-right font-normal">Reach</th>
                        <th className="w-16 text-right font-normal">Clicks</th>
                        <th className="w-16 text-right font-normal">Opens</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.posts.map((p) => (
                        <tr key={p.ref}>
                          <td className="max-w-0 truncate pr-2">
                            {p.title ?? p.ref}
                          </td>
                          <td className="text-right tabular-nums">
                            {num(p.impressions)}
                          </td>
                          <td className="text-right tabular-nums">
                            {num(p.clicks)}
                          </td>
                          <td className="text-right tabular-nums">
                            {num(p.opens)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          )
        }
      </CardData>
    </ChartCard>
  );
}
