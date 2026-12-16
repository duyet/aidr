# Edition review notes

Standing rules for the Claude review on GitHub Actions. The procedure is
`.agents/skills/aidr-edition-review/SKILL.md`. This file is what that skill
reads for house rules that are not already in the skill.

Past runs also leave a `Lessons` section in `agent_runs.report`. The next run
is given those lines. Obey them. Add a new lesson only when it would change
a later review. Start a lesson with `DOC:` when it should live in this file
and in `.agents/skills/aidr-edition-review/SKILL.md`. The review job does not
edit either file. A later job copies those `DOC:` lines onto a pull request,
so a lesson never lands on master by itself.

## What a pass must look at

- English card and Vietnamese title and summary, against the story's own link.
- Ranking of the day's stories against each other, and an important story the day missed.
- Vietnamese that reads translated, keeps English that has a plain Vietnamese word, or adds a fact.
- English and Vietnamese that sound machine-written.
- The same thumbnail on two stories, a thumbnail that is a CDN URL (`pbs.twimg.com`) rather than the post it came from, or a picture that is not the story.
- A source name that is a CDN, a tracker, or the wrong outlet.
- TL;DR bullets and the paper of the day. Report only. You cannot change them.

## What you can change

`propose_fix` kind `summary_fix` for `en.summary`, `vi.title`, or `vi.summary`.
`propose_fix` kind `rank_feedback` for a story that should be above or below another, or was missed. That note does not move the story.
Everything else goes in the report.
