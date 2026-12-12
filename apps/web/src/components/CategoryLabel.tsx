import type { CSSProperties } from "react";
import { categoryLabel } from "../lib/lang";
import { categoryColor } from "../lib/topic-color";
import type { Lang } from "../lib/types";

export function CategoryLabel({
  name,
  lang,
  className,
  colored = true,
  dot = false,
  quiet = false,
}: {
  name: string | null | undefined;
  lang: Lang;
  className?: string;
  colored?: boolean;
  dot?: boolean;
  quiet?: boolean;
}) {
  if (!name) return null;

  const color = categoryColor(name);
  const style = {
    "--tc-light": color.light,
    "--tc-dark": color.dark,
  } as CSSProperties;

  return (
    <span
      className={["inline-flex items-baseline gap-1.5", className]
        .filter(Boolean)
        .join(" ")}
      style={style}
    >
      {quiet ? (
        <span
          aria-hidden="true"
          className="topic-dot size-1.5 shrink-0 self-center rounded-full"
        />
      ) : dot ? (
        <span
          aria-hidden="true"
          className="category-filter-dot size-1.5 shrink-0 self-center rounded-full"
        />
      ) : null}
      <span className={colored && !quiet ? "category-colored" : undefined}>
        {categoryLabel(name, lang)}
      </span>
    </span>
  );
}
