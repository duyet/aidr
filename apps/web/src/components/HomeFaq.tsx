import { ABOUT_FAQ } from "../lib/about-faq";
import type { Lang } from "../lib/types";

/**
 * The About questions at the foot of the homepage, folded so the page stays
 * compact. The answers are in the server HTML, so agents that read only the
 * homepage still get what AI;DR is, what it costs and how to start.
 */
export function HomeFaq({ lang }: { lang: Lang }) {
  const block = ABOUT_FAQ.find((faq) => faq.lang === lang);
  if (!block) return null;
  return (
    <details lang={lang} className="group text-[14px] text-muted-foreground">
      <summary className="cursor-pointer text-[13px] font-medium hover:text-foreground">
        {block.title}
      </summary>
      <dl className="mt-3 flex flex-col gap-3">
        {block.entries.map(({ question, answer }) => (
          <div key={question}>
            <dt className="font-medium text-foreground">{question}</dt>
            <dd className="mt-0.5 [overflow-wrap:anywhere]">{answer}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
