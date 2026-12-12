import { callAnyrouter } from "../../worker/llm/call";
import { withLlmCallContext } from "../../worker/llm/call-log";
import { parseJson } from "../../worker/llm/json";
import { fenceUntrusted } from "../../worker/llm/prompt-safety";
import type { Env } from "../../worker/types";

export const JUDGE_RUN = "model-bench:judge";

export const DEFAULT_JUDGE = "anthropic/claude-sonnet-5-5";
export const CROSS_JUDGE = "openai/gpt-5.6-luna,openai/gpt-6.1-sol";

const familyOf = (id: string) => id.split("/")[0];

export function judgesFor(candidate: string): string[] {
  return [DEFAULT_JUDGE, CROSS_JUDGE].filter(
    (judge) => familyOf(judge) !== familyOf(candidate)
  );
}

export const judgeTag = (judge: string) =>
  familyOf(judge) === familyOf(DEFAULT_JUDGE) ? "jA" : "jO";

export type RubricKind = "vi" | "en-summary" | "tldr" | "explain";

const NATURAL_VI =
  "Reads as if a Vietnamese tech journalist wrote it: Vietnamese word order, active verbs, no calque, no stack of abstract nouns (sự, việc, những, các ... của ...), no stiff Sino-Vietnamese filler. 5 = reads like Vietnamese tech press; 3 = clear but sounds translated; 1 = garbled or hard to follow.";

export const RUBRICS: Record<RubricKind, Record<string, string>> = {
  vi: {
    natural: NATURAL_VI,
    faithful:
      "Every fact of the English is kept: names, numbers and their magnitude, dates, hedges, who did what. Nothing is added. 5 = nothing lost or changed; 3 = one minor detail lost or softened; 1 = a fact is wrong or invented.",
    terms:
      "Product, company and model names and the English jargon Vietnamese readers use (AI agent, open-weight, benchmark) stay in English; no English gloss in parentheses; no Vietnamese term with the wrong meaning. 5 = all right; 1 = a key term mistranslated.",
  },
  "en-summary": {
    grounded:
      "Every claim in the summary is stated in the source text. 5 = fully supported; 3 = one claim stretched; 1 = invents a fact.",
    informative:
      "The summary adds the most useful fact beyond the headline (a number, who, when, the consequence the source states). 5 = adds the key fact; 3 = adds a minor detail; 1 = restates the headline. An empty summary is right only when the source holds no fact beyond the headline: then score 5.",
    clear:
      "Plain, neutral, compact news English with no filler, hype, page chrome, or mention of the input. 5 = ready to publish; 1 = unusable.",
  },
  tldr: {
    grounded:
      'Every sentence of every English bullet is supported by the items it cites. Penalize a closing sentence that interprets or predicts ("signals", "The move", "could reshape") when the items do not say it. 5 = all supported; 3 = one unsupported sentence; 1 = several.',
    informative:
      "Bullets state the concrete news (who, what, numbers) and pick the stories a reader of AI news should know. 5 = dense and useful; 1 = vague.",
    natural_vi:
      "The Vietnamese bullets state the same facts as the English ones and read naturally. " +
      NATURAL_VI,
  },
  explain: {
    grounded:
      "The explanation adds no number, date, or claim about the story beyond the story text; definitions make no claim about this story. 5 = fully grounded; 1 = invents facts.",
    plain:
      "A reader new to AI news understands what happened and why it matters; it is not a copy of the summary. 5 = clear and plain; 1 = jargon or a copy.",
    language:
      "Fluent in its language. For Vietnamese: " +
      NATURAL_VI +
      " For English: plain, neutral English.",
  },
};

export interface RubricScore {
  scores: Record<string, number>;
  worst: string;
}

export async function rubricJudge(
  env: Env,
  judge: string,
  kind: RubricKind,
  source: unknown,
  output: unknown
): Promise<RubricScore> {
  const criteria = RUBRICS[kind];
  const names = Object.keys(criteria);
  const shape = `{"scores":{${names.map((n) => `"${n}":1-5`).join(",")}},"worst":"..."}`;
  const prompt = `You grade the output of a news pipeline step against its source. Score each criterion from 1 to 5 as defined. Be strict and consistent: a 5 is publishable as is.

Criteria:
${names.map((n) => `- ${n}: ${criteria[n]}`).join("\n")}

${fenceUntrusted("source", source)}

${fenceUntrusted("output", output)}

Respond with strict JSON only: ${shape}. "worst" names the single worst problem in at most 20 words, or "none".`;
  const { content } = await withLlmCallContext(JUDGE_RUN, () =>
    callAnyrouter(env, [{ role: "user", content: prompt }], {
      json: true,
      modelSpec: judge,
      task: "review",
      timeoutMs: 240_000,
      maxTokens: 1_024,
    })
  );
  const parsed = parseJson<{
    scores?: Record<string, unknown>;
    worst?: unknown;
  }>(content);
  const scores: Record<string, number> = {};
  for (const n of names) {
    const v = Number(parsed.scores?.[n]);
    if (!Number.isFinite(v) || v < 1 || v > 5)
      throw new Error(`judge gave no 1-5 score for ${n}`);
    scores[n] = (v - 1) / 4;
  }
  return { scores, worst: String(parsed.worst ?? "") };
}
