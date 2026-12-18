-- Lab blogs whose posts name a model (2026-12-18). Mirrors REGISTRY_0117 in
-- apps/web/worker/sources/catalog.ts (a test asserts they agree); the reason
-- for the rows is written there.
--
-- Upsert on name/type/config, never enabled: an operator who switched a
-- source off keeps it off, and a new row is inserted enabled by its default.
INSERT INTO sources (id, name, type, config, enabled) VALUES
  ('qwen-blog', 'Qwen blog', 'rss', '{"feed":"https://qwenlm.github.io/blog/index.xml","homepage":"https://qwenlm.github.io/blog/","maxItems":2}', 1),
  ('stability-ai', 'Stability AI', 'rss', '{"feed":"https://stability.ai/news-updates?format=rss","homepage":"https://stability.ai/news","maxItems":2}', 1),
  ('cohere-changelog', 'Cohere release notes', 'rss', '{"feed":"https://docs.cohere.com/changelog.rss","homepage":"https://docs.cohere.com/changelog","maxItems":2}', 1),
  ('replicate-blog', 'Replicate blog', 'rss', '{"feed":"https://replicate.com/blog/rss","homepage":"https://replicate.com/blog","maxItems":2}', 1)
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  type = excluded.type,
  config = excluded.config;
