import type { CSSProperties, ReactElement } from "react";
import { highlightKeywords, withoutVersion } from "../lib/keyword-highlight";
import { topicStyle } from "../lib/topic";
import { topicColor } from "../lib/topic-color";

const KIND_CLASS = { num: "kw-num", entity: "kw-entity" } as const;

function keywordStyle(word: string): CSSProperties {
  const color = topicColor(withoutVersion(word.trim()).toLowerCase());
  return {
    "--tc-light": color.light,
    "--tc-dark": color.dark,
  } as CSSProperties;
}

export function KeywordText({
  text,
  tags,
  ink = false,
  category,
  varied = false,
}: {
  text: string;
  tags: string[];
  ink?: boolean;
  category?: string | null;
  varied?: boolean;
}): ReactElement {
  const style = ink ? topicStyle(category) : undefined;
  return (
    <>
      {highlightKeywords(text, tags).map((s, i) =>
        s.kind ? (
          <span
            key={i}
            className={
              ink || varied ? "topic-ink font-semibold" : KIND_CLASS[s.kind]
            }
            style={varied ? keywordStyle(s.text) : style}
          >
            {s.text}
          </span>
        ) : (
          <span key={i}>{s.text}</span>
        )
      )}
    </>
  );
}
