#!/usr/bin/env node
// Print each voiced line's rate and run the review rubric's voice check (aidr-video-review voiceProblems) on it.
//   node scripts/pace.mjs [en|vi]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { voiceProblems } from "../../../.agents/skills/aidr-video-review/scripts/rubric.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const lang = process.argv[2] === "vi" ? "vi" : "en";
const script = JSON.parse(
  readFileSync(
    join(ROOT, lang === "vi" ? "data/script.vi.json" : "data/script.json"),
    "utf8"
  )
);
const parts = script.lines.map((l, i) => {
  const words = JSON.parse(
    readFileSync(join(ROOT, "assets/voice", lang, `${l.id}.words.json`), "utf8")
  );
  const text = l.say ?? l.text;
  const span = words.at(-1).end - words[0].start;
  console.log(
    l.id,
    (text.split(/\s+/).length / span).toFixed(2),
    "words/s over",
    span.toFixed(2),
    "s:",
    text
  );
  return { section: i, start: 0, text, words };
});
const problems = voiceProblems(parts, lang);
console.log(problems.length ? problems.join("\n") : "voice check: no problems");
