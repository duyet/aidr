import { Suspense } from "react";
import { lazyPanel } from "../../lib/lazy-panel";
import type { Lang } from "../../lib/types";

const card = lazyPanel(() =>
  import("./PaperOfDayCard").then((m) => m.PaperOfDayCard)
);

export function PaperOfDayCard({ lang }: { lang: Lang }) {
  return (
    <Suspense fallback={null}>
      <card.Component lang={lang} />
    </Suspense>
  );
}
