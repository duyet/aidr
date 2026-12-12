import { useState } from "react";
import { dayArchiveOgPath } from "../lib/day-archive";
import type { Lang } from "../lib/types";

export function DayCardView({
  date,
  lang,
  open,
  warm = false,
}: {
  date: string;
  lang: Lang;
  open: boolean;
  warm?: boolean;
}) {
  const [wanted, setWanted] = useState(false);
  if ((open || warm) && !wanted) setWanted(true);
  return (
    <div hidden={!open} className={open ? "flex justify-center" : "hidden"}>
      {wanted ? (
        <img
          src={dayArchiveOgPath(date, lang)}
          alt={
            lang === "vi"
              ? `Ảnh tóm tắt AI;DR ngày ${date}`
              : `AI;DR card for ${date}`
          }
          width={1200}
          height={630}
          decoding="async"
          className="h-auto max-h-[min(70vh,630px)] w-auto max-w-full rounded-xl object-contain shadow-lg"
        />
      ) : null}
    </div>
  );
}
