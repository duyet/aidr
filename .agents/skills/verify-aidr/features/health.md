# Pipeline health

`GET /api/health` is the status an uptime monitor reads: the newest ingest run and the time of the last fetched item.

## Sub-features

- `health-status` answers `ok` or `degraded` with HTTP 200, and `down` with 503.
- `health-freshness` reports `lastFetchedAt` and the latest run's start, finish, and failure flags.

## How to get to it (user POV)

- Open `https://aidr.today/api/health`.
- Read the run summary in the site footer.

## Driving it with verify-aidr

Preconditions:

- The site answers.

- **Probe.** Run `.agents/skills/verify-aidr/bin/verify-aidr drive health`. `ok` needs HTTP 200 with `pipeline` of `ok` or `degraded`; read `fetchedAgeMin`.
- **Doctor.** `verify-aidr doctor` includes the same block under `health`.
- **Why it is down.** Run `verify-aidr pipeline` for the run's error, step actions, and channel posts.

## Gotchas

- `degraded` passes. Report it with the claim, do not call the run clean.
- The answer is edge-cached for 60 seconds, so wait a minute after a run before reading it again.
- A healthy run is not proof that a channel post went out. Use `pipeline` for that.
