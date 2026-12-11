import { Suspense } from "react";
import { lazyPanel } from "../../lib/lazy-panel";
import type { Lang } from "../../lib/types";

/** The paper card mounts only once the Papers chip is picked, so its code
 *  stays out of the home page's first load. */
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
