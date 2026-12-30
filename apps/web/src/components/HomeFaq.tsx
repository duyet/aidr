import { ABOUT_FAQ, HOME_FAQ_COUNT } from "../lib/about-faq";
import type { Lang } from "../lib/types";

const SITE_LINK = /(https:\/\/aidr\.today(?:[^\s,]*[^\s,.])?)/;

/** An answer with its aidr.today URLs as links, shown without the scheme. */
function Answer({ text }: { text: string }) {
  return text.split(SITE_LINK).map((part, index) =>
    index % 2 === 1 ? (
      <a key={part} href={part} className="text-foreground hover:underline">
        {part.replace("https://", "")}
      </a>
    ) : (
      part
    )
  );
}

/**
 * The first About questions at the foot of the homepage, folded so the page
 * stays compact. The answers are in the server HTML, so agents that read only
 * the homepage still get what AI;DR is, what it costs and how to start.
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
        {block.entries.slice(0, HOME_FAQ_COUNT).map(({ question, answer }) => (
          <div key={question}>
            <dt className="font-medium text-foreground">{question}</dt>
            <dd className="mt-0.5 [overflow-wrap:break-word]">
              <Answer text={answer} />
            </dd>
          </div>
        ))}
      </dl>
      <a
        href="/about"
        className="mt-3 inline-block text-[13px] hover:text-foreground hover:underline"
      >
        {lang === "vi"
          ? "Thêm câu hỏi ở trang Giới thiệu"
          : "More on the About page"}
      </a>
    </details>
  );
}
