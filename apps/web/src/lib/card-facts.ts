import type { Lang, StoryCardText } from "./types";

type Fact = StoryCardText["facts"][number];

const MONTH =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
/** What may stand before the first digit of a figure: "US$", "up to", "Dec",
 *  "tháng". Any other word makes it a name, such as "Opus 5.6". */
const LEAD_RE = new RegExp(
  `^(?:${MONTH}|us|q|h|top|no|up|to|over|under|about|nearly|almost|least|at|more|less|than|from|ngày|tháng|quý|năm|hơn|dưới|trên|khoảng|gần|tới|đến|từ|ít|nhất|thứ|hạng)$`,
  "iu"
);
const YEAR_RE = /^(?:năm )?(?:19|20)\d\d$/iu;
/** "1,8" and "85,3%", never the "1,800" of English thousands. */
const DECIMAL_COMMA_RE = /(?<![\d,])(\d+),(\d{1,2})(?![\d,])/g;

/** An English text with the Vietnamese decimal comma taken out. */
export function englishDecimals(text: string): string {
  return text.replace(DECIMAL_COMMA_RE, "$1.$2");
}

function isFigure(value: string): boolean {
  const lead = value.slice(0, value.search(/\d/));
  return (
    /\d/.test(value) &&
    !YEAR_RE.test(value) &&
    (lead.match(/\p{L}+/gu) ?? []).every((word) => LEAD_RE.test(word))
  );
}

/** The key facts a card may show: figures only, in the language's own style. */
export function cardFacts(facts: readonly Fact[], lang: Lang): Fact[] {
  const shown = facts.filter((fact) => isFigure(fact.value));
  return lang === "en"
    ? shown.map(({ value, label }) => ({
        value: englishDecimals(value),
        label: englishDecimals(label),
      }))
    : shown;
}
