import { TabsContent } from "@aidr/ui";
import { Eye, Mail, Percent, UserCheck, UserPlus, Users } from "lucide-react";
import type {
  AudienceStats,
  Ga4AudienceView,
  SubscriberAudience,
} from "../../lib/audience-queries";
import { formatTokens } from "../../lib/format";
import { timeAgo } from "../../lib/lang";
import type { Lang } from "../../lib/types";
import type { ClientUsageRow, UsageHistory } from "../../lib/usage-history";
import { useSystemData } from "../../lib/use-system-stats";
import { AbCard } from "./AbCard";
import { BarList } from "./BarList";
import { CardData, CardSkeleton } from "./CardData";
import { ChartCard } from "./ChartCard";
import { DailyMetricChart } from "./DitherCharts";
import { API } from "./endpoints";
import { MailStatsCard } from "./MailStatsCard";
import { PageViewsCard } from "./PageViewsCard";
import { StatTile, StatTileSkeleton } from "./StatTile";
import { TAB_PANEL } from "./tab-spacing";

const SOURCE_LABELS: Record<string, string> = {
  blog: "Blog",
  news: "News",
  home: "Homepage",
  extension: "Extension",
  unknown: "Unknown",
};

const LANG_LABELS: Record<string, string> = {
  vi: "Vietnamese",
  en: "English",
};

function pageLabel(path: string | null | undefined): string {
  const withoutOrigin = (path ?? "").replace(/^https?:\/\/[^/]+/i, "");
  const trimmed = withoutOrigin.split("?")[0] ?? "";
  return trimmed.length > 1 ? trimmed : "/";
}

function sourceLabel(name: string | null | undefined): string {
  if (!name) return "Unknown";
  return SOURCE_LABELS[name] ?? name;
}

function langLabel(name: string): string {
  return LANG_LABELS[name] ?? name;
}

function digestLabel(size: number): string {
  return size === 1 ? "1 story" : `${size} stories`;
}

function ga4UnavailableDetail(ga4: Ga4AudienceView): string {
  switch (ga4.status) {
    case "unconfigured":
      return "GA4 sync has not run yet";
    case "error":
      return "Snapshot could not be read";
    default:
      return "Unavailable";
  }
}

function TrafficTile({
  ga4,
  icon,
  label,
  value,
  sublabel,
  lang,
}: {
  ga4: Ga4AudienceView;
  icon: typeof Eye;
  label: string;
  value: string | null;
  sublabel: string;
  lang: Lang;
}) {
  if (
    !ga4.audience ||
    ga4.status === "unconfigured" ||
    ga4.status === "error"
  ) {
    return (
      <div role="status" aria-live="polite" className="h-full">
        <StatTile
          icon={icon}
          label={label}
          value="Unavailable"
          numeric={false}
          sublabel={ga4UnavailableDetail(ga4)}
        />
      </div>
    );
  }
  return (
    <StatTile
      icon={icon}
      label={label}
      value={value}
      sublabel={
        ga4.status === "stale"
          ? `Snapshot ${timeAgo(ga4.fetchedAt ?? 0, Date.now(), lang)}`
          : sublabel
      }
    />
  );
}

function TrafficTiles({ ga4, lang }: { ga4: Ga4AudienceView; lang: Lang }) {
  const audience = ga4.audience;
  return (
    <>
      <TrafficTile
        ga4={ga4}
        icon={Eye}
        label="Page views"
        value={audience ? formatTokens(audience.views28d) : null}
        sublabel="Last 28 days"
        lang={lang}
      />
      <TrafficTile
        ga4={ga4}
        icon={UserCheck}
        label="Active today"
        value={audience?.dau != null ? String(audience.dau) : "—"}
        sublabel="DAU, latest day"
        lang={lang}
      />
      <TrafficTile
        ga4={ga4}
        icon={Users}
        label="Monthly users"
        value={audience ? formatTokens(audience.mau) : null}
        sublabel="MAU, last 28 days"
        lang={lang}
      />
      <TrafficTile
        ga4={ga4}
        icon={Percent}
        label="Stickiness"
        value={audience?.stickiness != null ? `${audience.stickiness}%` : "—"}
        sublabel="DAU / MAU"
        lang={lang}
      />
    </>
  );
}

function SubscriberTiles({ subs }: { subs: SubscriberAudience }) {
  return (
    <>
      <StatTile
        icon={Mail}
        label="Subscribers"
        value={String(subs.confirmed)}
        sublabel="Confirmed email"
      />
      <StatTile
        icon={UserPlus}
        label="New subs"
        value={String(subs.new28d)}
        sublabel={`${subs.new7d} in 7 days`}
      />
    </>
  );
}

function StatTiles({ stats, lang }: { stats: AudienceStats; lang: Lang }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <TrafficTiles ga4={stats.ga4} lang={lang} />
      <SubscriberTiles subs={stats.subscribers} />
    </div>
  );
}

function StatRowSkeleton() {
  return (
    <>
      <StatTileSkeleton />
      <StatTileSkeleton />
      <StatTileSkeleton />
      <StatTileSkeleton />
      <StatTileSkeleton />
      <StatTileSkeleton />
    </>
  );
}

function SessionsCard({
  ga4,
  title,
  subtitle,
  rows,
}: {
  ga4: Ga4AudienceView;
  title: string;
  subtitle: string;
  rows: Ga4AudienceView["channels"] | undefined;
}) {
  return (
    <ChartCard title={title} subtitle={subtitle}>
      <BarList
        data={rows ?? []}
        emptyLabel={
          ga4.audience ? "No sessions recorded yet." : ga4UnavailableDetail(ga4)
        }
      />
    </ChartCard>
  );
}

function TrafficCards({ ga4 }: { ga4: Ga4AudienceView }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <ChartCard
        title="Page views per day"
        subtitle="GA4 screenPageViews, last 90 days"
      >
        {ga4.audience ? (
          <DailyMetricChart
            data={ga4.viewsPerDay ?? []}
            seriesKey="views"
            label="Views"
            color="blue"
            emptyLabel="No page views in this range yet."
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            {ga4UnavailableDetail(ga4)}.
          </p>
        )}
      </ChartCard>
      <ChartCard
        title="Active users per day"
        subtitle="GA4 activeUsers, last 90 days"
      >
        {ga4.audience ? (
          <DailyMetricChart
            data={ga4.usersPerDay ?? []}
            seriesKey="users"
            label="Active users"
            color="purple"
            emptyLabel="No active users in this range yet."
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            {ga4UnavailableDetail(ga4)}.
          </p>
        )}
      </ChartCard>
      <ChartCard title="Top pages" subtitle="Page views, last 28 days">
        <BarList
          data={(ga4.topPages ?? []).map((p) => ({
            name: pageLabel(p.name),
            count: p.count,
          }))}
          emptyLabel={
            ga4.audience
              ? "No page views recorded yet."
              : ga4UnavailableDetail(ga4)
          }
        />
      </ChartCard>
      <SessionsCard
        ga4={ga4}
        title="Channels"
        subtitle="GA4 sessions by default channel group, last 28 days"
        rows={ga4.channels}
      />
      <SessionsCard
        ga4={ga4}
        title="Source / medium"
        subtitle="GA4 sessions by source and medium, last 28 days"
        rows={ga4.sourceMedium}
      />
      <SessionsCard
        ga4={ga4}
        title="Landing pages"
        subtitle="GA4 sessions by first page, last 28 days"
        rows={(ga4.landingPages ?? []).map((p) => ({
          name: pageLabel(p.name),
          count: p.count,
        }))}
      />
    </div>
  );
}

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

function shareOf(count: number, total: number): string {
  if (total <= 0) return "0%";
  return `${((100 * count) / total).toFixed(1)}%`;
}

function humanNote(usage: UsageHistory): string {
  const { humans } = usage;
  if (!humans.day) return "No release-app opens in the archive yet.";
  return `${formatCount(humans.devices)} release-app devices have opened AI;DR at least once. ${formatCount(humans.opened)} opened on ${humans.day}. ${formatCount(humans.openedMonth)} opened in ${humans.month}. A dev build is in the request table and not in this count.`;
}

function ClientTable({ rows }: { rows: ClientUsageRow[] }) {
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-muted-foreground">
          <th className="py-1 font-medium">Client</th>
          <th className="py-1 text-right font-medium">Requests</th>
          <th className="py-1 text-right font-medium">Share</th>
          <th className="py-1 text-right font-medium">Last 14 days</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.name} className="border-t border-border">
            <td className="py-1.5">{row.name}</td>
            <td className="py-1.5 text-right tabular-nums">
              {formatCount(row.count)}
            </td>
            <td className="py-1.5 text-right tabular-nums">
              {shareOf(row.count, total)}
            </td>
            <td className="py-1.5 text-right tabular-nums">
              {formatCount(row.recent)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function usageNote(usage: UsageHistory): string {
  if (usage.status === "unconfigured")
    return "The Basin archive is not configured.";
  if (usage.status === "unavailable")
    return "The Basin archive could not be read.";
  return "No settled requests in the archive yet.";
}

function UsageCards({ usage }: { usage: UsageHistory }) {
  const ready = usage.status === "ok" && usage.requestsPerDay.length > 0;
  const span =
    usage.from && usage.to ? `${usage.from} to ${usage.to}` : "Settled days";
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <ChartCard
        title="Requests per day"
        subtitle={`${span}. Archived in Basin. Today is still settling.`}
      >
        {ready ? (
          <DailyMetricChart
            data={usage.requestsPerDay}
            seriesKey="requests"
            label="Requests"
            color="orange"
            emptyLabel={usageNote(usage)}
          />
        ) : (
          <p className="text-xs text-muted-foreground">{usageNote(usage)}</p>
        )}
      </ChartCard>
      <ChartCard
        title="Requests by client"
        subtitle="Settled days from the Basin rollup. Requests are not people."
      >
        {usage.byClient.length > 0 ? (
          <>
            <ClientTable rows={usage.byClient} />
            <p className="mt-3 text-xs text-muted-foreground">
              {humanNote(usage)}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{usageNote(usage)}</p>
        )}
      </ChartCard>
      <ChartCard
        title="iPhone readers per day"
        subtitle="First open that day. A floor, not a census."
      >
        {usage.readersPerDay.length > 0 ? (
          <DailyMetricChart
            data={usage.readersPerDay}
            seriesKey="readers"
            label="Readers"
            color="purple"
            emptyLabel="No reader marks in the archive yet."
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            No reader marks in the archive yet.
          </p>
        )}
      </ChartCard>
      <ChartCard
        title="iPhone installs per day"
        subtitle="First open ever. A floor, not App Store installs."
      >
        {usage.installsPerDay.length > 0 ? (
          <DailyMetricChart
            data={usage.installsPerDay}
            seriesKey="installs"
            label="Installs"
            color="green"
            emptyLabel="No install marks in the archive yet."
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            No install marks in the archive yet.
          </p>
        )}
      </ChartCard>
    </div>
  );
}

function SubscriberCards({ subs }: { subs: SubscriberAudience }) {
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <ChartCard
        title="Subscribers per day"
        subtitle="Confirmed signups, last 90 days"
      >
        <DailyMetricChart
          data={subs.newPerDay ?? []}
          seriesKey="signups"
          label="Signups"
          color="green"
          emptyLabel="No confirmed signups in this range yet."
        />
      </ChartCard>
      <ChartCard
        title="Subscribers by signup source"
        subtitle="Where the subscription form was used"
      >
        <BarList
          data={(subs.bySource ?? []).map((s) => ({
            name: sourceLabel(s.name),
            count: s.count,
          }))}
          emptyLabel="No signup sources recorded yet."
        />
      </ChartCard>
      <MailStatsCard />
      <ChartCard title="Subscribers by language" subtitle="Digest language">
        <BarList
          data={(subs.byLang ?? []).map((l) => ({
            name: langLabel(l.name),
            count: l.count,
          }))}
          emptyLabel="No subscribers yet."
        />
      </ChartCard>
      <ChartCard title="Digest size" subtitle="Stories per email">
        <BarList
          data={(subs.byDigestSize ?? []).map((d) => ({
            name: digestLabel(d.size),
            count: d.count,
          }))}
          emptyLabel="No subscribers yet."
        />
      </ChartCard>
    </div>
  );
}

export function AudienceTab({ lang }: { lang: Lang }) {
  const state = useSystemData<AudienceStats>(API.audience);

  return (
    <TabsContent value="audience" className={TAB_PANEL}>
      <CardData
        className="contents"
        state={state}
        skeleton={<StatRowSkeleton />}
      >
        {(stats) => <StatTiles stats={stats} lang={lang} />}
      </CardData>
      <div className="space-y-3">
        <AbCard />
        {state.data ? (
          <>
            <PageViewsCard pageViews={state.data.pageViews} lang={lang} />
            <TrafficCards ga4={state.data.ga4} />
            {state.data.usage ? <UsageCards usage={state.data.usage} /> : null}
            <SubscriberCards subs={state.data.subscribers} />
          </>
        ) : state.error ? (
          <p className="text-sm text-muted-foreground">
            Couldn't load audience data.
          </p>
        ) : (
          <>
            <CardSkeleton tall />
            <CardSkeleton tall />
          </>
        )}
      </div>
    </TabsContent>
  );
}
