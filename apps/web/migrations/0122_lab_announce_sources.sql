-- Lab announcement surfaces checked on 2026-12-25. Mirrors REGISTRY_0122
-- in apps/web/worker/sources/catalog.ts (a test asserts they agree).
--
-- Gemini's product feed carries model posts the Google AI feed does not.
-- DeepSeek's docs changelog is the dated model-release list, and it has no RSS.
-- IBM Research is an RSS feed behind the AI title filter. Thinking Machines
-- and Black Forest Labs have dated blog lists and no RSS.
--
-- Upsert on name/type/config, never enabled: an operator who switched a
-- source off keeps it off, and a new row is inserted enabled by its default.
INSERT INTO sources (id, name, type, config, enabled) VALUES
  ('gemini', 'Gemini', 'rss', '{"feed":"https://blog.google/products-and-platforms/products/gemini/rss/","homepage":"https://blog.google","maxItems":2}', 1),
  ('deepseek-updates', 'DeepSeek changelog', 'deepseek', '{"homepage":"https://api-docs.deepseek.com/updates","maxItems":2}', 1),
  ('ibm-research', 'IBM Research', 'rss', '{"feed":"https://research.ibm.com/rss","homepage":"https://research.ibm.com","keywordFilter":"ai","maxItems":2}', 1),
  ('thinking-machines', 'Thinking Machines', 'thinkingmachines', '{"homepage":"https://thinkingmachines.ai","maxItems":2}', 1),
  ('bfl', 'Black Forest Labs', 'bfl', '{"homepage":"https://bfl.ai","maxItems":2}', 1)
ON CONFLICT(id) DO UPDATE SET
  name = excluded.name,
  type = excluded.type,
  config = excluded.config;
