/**
 * Prompts of the Explain step (ALGORITHM.md §10f). The story's title and
 * summary reach the model as escaped JSON inside a fence, never as
 * instructions. English reads the English text only; Vietnamese reads the
 * Vietnamese text and the English as a reference for names and numbers.
 */
import { EXPLAIN_FIELD_MAX } from "../../src/lib/explain.js";
import { fenceUntrusted } from "../llm/prompt-safety.js";

export const EXPLAIN_SYSTEM_EN =
  "You explain AI news to readers who have not followed it. You are exact, plain and neutral, and you answer with strict JSON only.";

export interface ExplainPromptStory {
  title: string;
  summary: string;
}

const SHAPE =
  '{"simple":"...","why":"...","terms":[{"term":"...","definition":"..."}]}';

export function explainPrompt(
  lang: "en" | "vi",
  story: ExplainPromptStory,
  reference?: ExplainPromptStory
): string {
  const max = EXPLAIN_FIELD_MAX[lang];
  const language = lang === "vi" ? "Vietnamese" : "English";
  const source =
    lang === "vi" && reference
      ? { title: story.title, summary: story.summary, english: reference }
      : { title: story.title, summary: story.summary };
  const referenceRule =
    lang === "vi"
      ? "\n- Write natural Vietnamese in the house style above, the way a Vietnamese tech journalist would say it, never word by word. Keep names and numbers exactly as the story gives them. The English text, when present, is only a reference for names and numbers; do not translate it. Vietnamese may run a quarter longer."
      : "";
  return `Explain this news story to someone who has not followed AI news. Write in ${language}. Use only what the title and summary below say, plus plain definitions of terms.

Fields:
- "simple": 2 to 4 short sentences on what happened, in plainer words than the summary and not a copy of it (at most ${max.simple} characters).
- "why": 1 to 3 sentences on the consequence the story states or directly implies, using only its facts (at most ${max.why}).
- "terms": 1 to 3 terms from the title or summary that a non-expert may not know. Each is {"term": the words exactly as written in the title or summary (at most ${max.term}), "definition": a plain definition that makes no claim about this story (at most ${max.definition})}.

Rules:
- Never write a number, percentage, size, count or date the title and summary do not state. If unsure, leave the number out.
- Keep company, product, model and benchmark names exactly as written.
- Third person, neutral. No "I", "we" or "you". No advice, no opinion, no hype words, no URL, no emoji.${referenceRule}

${fenceUntrusted("story", source)}

Respond with strict JSON only: ${SHAPE}`;
}
