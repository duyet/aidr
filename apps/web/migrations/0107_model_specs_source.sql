-- Where a model's context window came from, and when its Hugging Face config was
-- last read (worker/model-releases/specs.ts, ALGORITHM.md §8b, "Context window
-- and price"). context_source is 'anyrouter', 'openrouter' or 'hf-config'; NULL
-- beside a value means the OpenRouter listing wrote it. config_checked_at is the
-- epoch second the repo's config.json was last asked for, whether or not it
-- stated a window, so a gated repo or one with no window is not asked every run.
-- Prices come only from OpenRouter, so they need no source column.
-- Rollback: additive, so older code ignores the columns; to remove them,
-- ALTER TABLE model_releases DROP COLUMN context_source and DROP COLUMN
-- config_checked_at (one statement each). The values in context_tokens and the
-- price columns stay.
ALTER TABLE model_releases ADD COLUMN context_source TEXT;
ALTER TABLE model_releases ADD COLUMN config_checked_at INTEGER;
