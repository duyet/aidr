import { useEffect, useRef } from "react";
import { abSeen } from "../../lib/ab";
import type { Lang } from "../../lib/types";
import { WeeklySignupPanel } from "../WeeklySubscribeCta";

/** The weekly sign-up under the brief, shown only in version B of its test. */
export function HomeWeekly({ lang }: { lang: Lang }) {
  const spot = useRef<HTMLDivElement>(null);
  useEffect(() => abSeen("weekly", spot.current), []);
  return (
    <div ref={spot}>
      <div className="ab-weekly hidden">
        <WeeklySignupPanel lang={lang} />
      </div>
    </div>
  );
}
