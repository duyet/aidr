-- A Hacker News story keeps the article in items.url. The comment thread is a
-- discussion row. Some published hn rows never got that row. Their external_id
-- is the numeric HN id, so the thread URL can be filled without a fetch.
-- Rollback: delete the rows this insert added. See
-- docs/decisions/migration-rollback.md.
INSERT INTO item_sources (item_id, position, kind, author, posted_at, quote, url)
SELECT i.id,
       COALESCE(
         (SELECT MAX(s.position) + 1 FROM item_sources s WHERE s.item_id = i.id),
         0
       ),
       'discussion',
       NULL,
       NULL,
       NULL,
       'https://news.ycombinator.com/item?id=' || i.external_id
FROM items i
WHERE i.source_id = 'hn'
  AND i.status = 'published'
  AND i.external_id GLOB '[0-9]*'
  AND i.external_id NOT GLOB '*[^0-9]*'
  AND NOT EXISTS (
    SELECT 1 FROM item_sources s
    WHERE s.item_id = i.id
      AND s.url LIKE 'https://news.ycombinator.com/item?id=%'
  );
