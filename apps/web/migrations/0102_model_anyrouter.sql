-- The AnyRouter page of a model, matched at ingest (worker/model-releases/
-- anyrouter.ts) so /api/models can link it without asking AnyRouter per request.
-- anyrouter_id is the id AnyRouter's public catalog lists the model under
-- (the same id space as OpenRouter, "openai/gpt-6.3-astra"), or NULL when the
-- catalog does not list it. The page is https://anyrouter.dev/model/<id>.
-- Rollback: additive, so older code ignores the column; to remove it,
-- ALTER TABLE model_releases DROP COLUMN anyrouter_id. The ids are matched
-- again on the next ingest run.
ALTER TABLE model_releases ADD COLUMN anyrouter_id TEXT;
