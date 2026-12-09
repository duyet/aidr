#!/usr/bin/env python3
"""Print the xcodebuild test filters of one UI test shard, one per line.

usage: ui-shards.py <shard number, from 1>

The named shards list their classes. The last shard runs everything else, so a
new test class cannot be dropped: it lands there until someone moves it.
Balanced by class seconds from run 48182388167 (about 1110 to 1135 s each):
Settings 995, Brief 551, Story 454, Archive 386, Today 370, Interaction 256,
Navigation 106, ReadLike 99, Account 65, Gallery 40, CalendarLayout 34.
"""
import sys

NAMED = [
    ["SettingsJourneyTests", "AccountJourneyTests", "GalleryJourneyTests", "CalendarLayoutTests"],
    ["BriefJourneyTests", "StoryJourneyTests", "NavigationJourneyTests"],
]
# Run elsewhere (perf, release-smoke) or by hand (App Store screenshots).
EXCLUDED = ["PerformanceTests", "AppStoreScreenshotTests", "ReleaseSmokeTests"]
SHARDS = len(NAMED) + 1


def filters(shard):
    if not 1 <= shard <= SHARDS:
        raise ValueError(f"shard {shard} is not in 1...{SHARDS}")
    if shard <= len(NAMED):
        return [f"-only-testing:AIDRUITests/{name}" for name in NAMED[shard - 1]]
    skip = [name for names in NAMED for name in names] + EXCLUDED
    return ["-only-testing:AIDRUITests"] + [f"-skip-testing:AIDRUITests/{name}" for name in skip]


if __name__ == "__main__":
    print("\n".join(filters(int(sys.argv[1]))))
