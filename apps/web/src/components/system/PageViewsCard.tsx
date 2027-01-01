import type { PageViewAudience } from "../../lib/audience-queries";
import type { Lang } from "../../lib/types";
import { ChartCard } from "./ChartCard";

const COPY = {
  en: {
    title: "Who loaded a page",
    how: "A person tapped, typed, or scrolled. A bot user agent, an automated browser, or a bot Cloudflare verified counts as a bot. The page ran and nobody acted: that is not sure, and it is not added to the other two. A bot that runs no script is not in these numbers.",
    empty: "No page views recorded yet.",
    human: "Person",
    bot: "Bot",
    unsure: "Not sure",
    total: "Last 28 days",
  },
  vi: {
    title: "Ai đã mở trang",
    how: "Một người đã chạm, gõ hoặc cuộn thì tính là người. Chuỗi trình duyệt của bot, trình duyệt tự động, hoặc bot Cloudflare đã xác minh thì tính là bot. Trang chạy mà chưa có hành động nào thì là chưa rõ, và không được cộng vào hai lớp kia. Bot không chạy script thì không có trong các số này.",
    empty: "Chưa ghi lượt xem trang nào.",
    human: "Người",
    bot: "Bot",
    unsure: "Chưa rõ",
    total: "28 ngày qua",
  },
} as const;

export function PageViewsCard({
  pageViews,
  lang,
}: {
  pageViews: PageViewAudience;
  lang: Lang;
}) {
  const copy = COPY[lang];
  const none =
    pageViews.human === 0 && pageViews.bot === 0 && pageViews.unsure === 0;
  return (
    <ChartCard title={copy.title} subtitle={copy.how}>
      {none ? (
        <p className="text-xs text-muted-foreground">{copy.empty}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {copy.total}: {copy.human} {pageViews.human}, {copy.bot}{" "}
            {pageViews.bot}, {copy.unsure} {pageViews.unsure}
          </p>
          <table className="w-full text-xs text-muted-foreground">
            <thead>
              <tr>
                <th className="py-0.5 text-left font-medium">{copy.total}</th>
                <th className="py-0.5 text-right font-medium">{copy.human}</th>
                <th className="py-0.5 text-right font-medium">{copy.bot}</th>
                <th className="py-0.5 text-right font-medium">{copy.unsure}</th>
              </tr>
            </thead>
            <tbody>
              {pageViews.days.map((day) => (
                <tr key={day.date}>
                  <td className="py-0.5">{day.date}</td>
                  <td className="py-0.5 text-right tabular-nums">
                    {day.human}
                  </td>
                  <td className="py-0.5 text-right tabular-nums">{day.bot}</td>
                  <td className="py-0.5 text-right tabular-nums">
                    {day.unsure}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </ChartCard>
  );
}
