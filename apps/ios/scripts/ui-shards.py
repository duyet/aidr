#!/usr/bin/env python3
"""Print the xcodebuild test filters of one UI test shard, one per line.

usage: ui-shards.py <shard number, from 1>

The named shards list their classes. The last shard runs everything else, so a
new test class cannot be dropped: it lands there until someone moves it.
Balanced by class seconds from run 49060729524 (the catch-all shard had grown
to 3701 s and hit its 70 minute step limit twice); about 2040 to 2150 s each:
Today 878, Brief 868, Interaction 766, Settings 681, Story 557, Archive 543,
Onboarding 538, Papers 385, Taste 352, ReadLike 237, Navigation 184,
Gallery 102, Account 87, CalendarLayout 35.
"""
import sys

NAMED = [
    [
        "SettingsJourneyTests", "AccountJourneyTests", "GalleryJourneyTests", "CalendarLayoutTests",
        "ArchiveJourneyTests", "ReadLikeJourneyTests", "TasteJourneyTests",
    ],
    ["BriefJourneyTests", "StoryJourneyTests", "NavigationJourneyTests", "OnboardingJourneyTests"],
]
# Run elsewhere (perf, release-smoke) or by hand (App Store screenshots).
EXCLUDED = ["PerformanceTests", "ProfileTests", "CompareTests", "AppStoreScreenshotTests", "ReleaseSmokeTests"]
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
