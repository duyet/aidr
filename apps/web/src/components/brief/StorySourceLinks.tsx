import { useState } from "react";
import type { Lang } from "../../lib/types";
import type { SourceLink } from "../story-page/lib";

const LINK =
  "inline-flex min-h-11 items-center gap-1.5 rounded-[6px] text-[13.5px] min-[700px]:min-h-8";

const initial = (label: string) =>
  label
    .replace(/^(the\s+|@)/i, "")
    .charAt(0)
    .toUpperCase();

function Mark({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-input bg-background text-[10px] font-semibold leading-none text-foreground"
    >
      {initial(label)}
    </span>
  );
}

/** The closed story's line: who reported it first, and how many more. */
export function SourceNames({ links }: { links: SourceLink[] }) {
  const [first] = links;
  if (!first) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className="flex shrink-0 gap-0.5">
        {links.slice(0, 3).map((link) => (
          <Mark key={link.key} label={link.label} />
        ))}
      </span>
      <span className="min-w-0 truncate">{first.label}</span>
      {links.length > 1 && (
        <span className="shrink-0 tabular-nums">+{links.length - 1}</span>
      )}
    </span>
  );
}

function SourceItem({
  link,
  onOpen,
}: {
  link: SourceLink;
  onOpen: () => void;
}) {
  const inner = (
    <>
      <Mark label={link.label} />
      <span className="min-w-0 break-words">{link.label}</span>
    </>
  );
  return (
    <li className="min-w-0">
      {link.href ? (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpen}
          className={`${LINK} hover:underline hover:underline-offset-[3px]`}
        >
          {inner}
        </a>
      ) : (
        <span className={LINK}>{inner}</span>
      )}
    </li>
  );
}

/** Every source as a link. Accounts on X wait behind one button. */
export function StorySourceLinks({
  outlets,
  onX,
  lang,
  onOpen,
}: {
  outlets: SourceLink[];
  onX: SourceLink[];
  lang: Lang;
  onOpen: () => void;
}) {
  const [all, setAll] = useState(false);
  const showX = all || outlets.length === 0;
  if (outlets.length + onX.length === 0) return null;
  return (
    <ul
      aria-label={lang === "vi" ? "Nguồn" : "Sources"}
      className="flex list-none flex-wrap gap-x-4 pl-0"
    >
      {outlets.map((link) => (
        <SourceItem key={link.key} link={link} onOpen={onOpen} />
      ))}
      {onX.length > 0 && outlets.length > 0 && (
        <li>
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll((v) => !v)}
            className={`${LINK} font-medium text-accent`}
          >
            {onX.length} {lang === "vi" ? "trên X" : "on X"}
          </button>
        </li>
      )}
      {showX &&
        onX.map((link) => (
          <SourceItem key={link.key} link={link} onOpen={onOpen} />
        ))}
    </ul>
  );
}
