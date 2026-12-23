-- Website design tests (worker/ab.ts, src/lib/ab.ts). One row per test,
-- version, UTC day and event, counting browsers in which a person acted.
-- `event` is 'seen' (the browser met the tested spot) or 'goal' (it then did
-- what the test hopes for). No visitor id, IP, user agent or cookie is stored.
CREATE TABLE IF NOT EXISTS ab_counts (
  test TEXT NOT NULL,
  variant TEXT NOT NULL CHECK (variant IN ('a', 'b')),
  day TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('seen', 'goal')),
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (test, variant, day, event)
);
