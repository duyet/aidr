# aidr issue loop (herdr-desk job `local:issue-loop`)

You run unattended. Read `.agents/skills/aidr-issue-loop/SKILL.md` and follow its **Run** section exactly: intake → triage → claim → fix (headless Claude, at most 3, two at a time) → extra checks → ship one fix at a time with `pnpm ship`, revert on red CI or a failed smoke → close each validated issue with its commit → clean up → one notify.

Write `changes.md` in the run folder with the summary from the skill's **Report** section. If intake filed nothing and the queue had nothing ready, write `no issue-loop work` and send no notification.
