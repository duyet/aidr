-- News and marketing trade feeds (2026-12-12, #1332). Mirrors REGISTRY_0096 in
-- apps/web/worker/sources/catalog.ts (a test asserts they agree); the reason
-- for the rows is written there.
--
-- Upsert on name/type/config, never enabled: an operator who switched a
-- source off keeps it off, and a new row is inserted enabled by its default.
INSERT INTO sources (id, name, type, config, enabled) VALUES
  ('niemanlab', 'Nieman Lab', 'rss', '{"feed":"https://www.niemanlab.org/feed/","homepage":"https://www.niemanlab.org","keywordFilter":"ai","maxItems":2}', 1),
  ('pressgazette', 'Press Gazette', 'rss', '{"feed":"https://pressgazette.co.uk/feed/","homepage":"https://pressgazette.co.uk","keywordFilter":"ai","maxItems":2}', 1),
  ('digiday', 'Digiday', 'rss', '{"feed":"https://digiday.com/feed/","homepage":"https://digiday.com","keywordFilter":"ai","maxItems":2}', 1),
  ('martech', 'MarTech', 'rss', '{"feed":"https://martech.org/feed/","homepage":"https://martech.org","keywordFilter":"ai","maxItems":2}', 1),
  ('adexchanger', 'AdExchanger', 'rss', '{"feed":"https://www.adexchanger.com/feed/","homepage":"https://www.adexchanger.com","keywordFilter":"ai","maxItems":2}', 1)
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  type = excluded.type,
  config = excluded.config;
