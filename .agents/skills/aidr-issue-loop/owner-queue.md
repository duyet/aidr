# aidr owner queue (herdr-desk job `local:owner-queue`)

You run unattended once a week, Monday 01:00. You read issues and send one notice. You change nothing.

## Steps

1. List the open issues that wait for the owner:

   ```bash
   gh issue list -R duyet/aidr --state open --label needs-owner --limit 100 --json number,title,createdAt,updatedAt,url
   ```

2. For each issue, read it and its last comment (`gh issue view <n> -R duyet/aidr --comments`). Write one line: `#<n> <title> (<age> days): <the one decision or access the owner must give>`. If you cannot name one decision, write `unclear: read the thread`.
3. Sort by age, oldest first. Put the three #962 steps first, as sub-lines, until `gh run list -R duyet/aidr --workflow daily-reel.yml --limit 2 --json conclusion` shows two green runs in a row:
   - re-mint the YouTube token and publish the OAuth consent screen;
   - set the repo variable `YOUTUBE_BROKER_URL`;
   - give the Worker secret `GITHUB_ALERT_TOKEN` Actions read and write.
4. Put the list in `changes.md` with the run date.
5. Send one notice with the list: `node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs notify "<list>"`. A failed notice goes in `changes.md` and must not fail the run.

If no issue has `needs-owner`, write `no owner queue` and send nothing.

## Never

- Comment on, label, close or reopen an issue. An issue the owner answers in a comment loses `needs-owner` and re-enters triage in the issue loop.
- Do any owner step yourself: no secret, no variable, no token, no deploy.
