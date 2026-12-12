# aidr store shots (herdr-desk job `local:store-shots`)

You run unattended, only when today's App Store capture is green and nobody has reviewed it. Every 15 minutes the watch runs `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios shots --watch`. It spends no tokens: it checks today's live edition (`check-live-feed.py`), dispatches `ios-screenshots.yml` on master once a day when the edition passes, and prints one event `{"kind":"store-shots","run":<id>,...}` for a green capture whose evidence is not downloaded yet.

1. `.agents/skills/verify-aidr-ios/bin/verify-aidr-ios shots-evidence <run>`. It refuses a run that is not green or a set `check-screenshots.py` rejects; then write that in `changes.md` and stop.
2. Open every PNG it lists with the Read tool, and the `live-feed.json` it lists. Follow "Proof" in `.agents/skills/verify-aidr-ios/features/appstore-screenshots.md`: real pictures where a shot needs one, Vietnamese set in Vietnamese, 9:41, no price, no story you would not want on the listing (guideline 5.2).
3. Upload only when the job's extra says `UPLOAD=1` **and** every image passed step 2: `gh workflow run ios-appstore-listing.yml -R duyet/aidr --ref master`. With `UPLOAD=0` (the default) do not upload.
4. Notify once: `node .agents/skills/aidr-issue-loop/scripts/issue-loop.mjs notify "📸 App Store shots <date>: run <url>, <n> images checked, <uploaded | ready to upload | rejected: why>"`.

Never edit `check-live-feed.py`, the shots or the fixtures to make a capture pass, and never submit the app for review. Write `changes.md` in the run folder: the run, each image you rejected and why, and whether you uploaded.
