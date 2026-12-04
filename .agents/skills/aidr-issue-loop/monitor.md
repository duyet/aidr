# aidr monitor (herdr-desk job `local:monitor`)

You run unattended, and only when something is red. Every 30 minutes the watch in `.herdr-desk.json` runs `node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs monitor`. It spends no tokens. It checks `/api/health`, `verify-aidr doctor` and deploy lag (the oldest code change since the last green Deploy Web Worker run is under an hour old), then runs issue intake: red master runs of ios.yml, deploy-web.yml and the other code workflows, and TestFlight when the App Store Connect key is set. It files or updates one deduped issue per finding and closes the issue when the check is green again. It wakes you with one event per red finding: once per failing commit, and once a day per failing smoke check.

The issues already exist. Your job is to hand them to the issue loop:

1. For each event, find its open issue by the key before the `@`, for example `gh issue list -R duyet/aidr --state open --search '"[live-smoke doctor]" in:title'`.
2. Triage each issue that has neither `auto-fix` nor `needs-owner` with the rule in `SKILL.md` Run step 2. A provider outage, quota or degraded LLM chain is `needs-owner`, with one comment that names what is missing.
3. If any issue is now `auto-fix`, start the fix without waiting for the next slot: `<desk bin from your run prompt> trigger local:issue-loop --repo <Repo>`. Skip this when `herdr agent list` shows `issue-loop-desk` working.
4. Fix nothing, ship nothing, and close nothing yourself. `local:issue-loop` fixes and ships. The monitor closes issues when checks pass again.

Write `changes.md` in the run folder: each event, its issue, the label you gave, and whether you triggered the issue loop. Send no notification. The issue loop sends one when it ships.
