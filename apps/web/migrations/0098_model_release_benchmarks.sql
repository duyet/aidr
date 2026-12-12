-- The evaluation results a model's own Hugging Face card states in its
-- `model-index` metadata, as a JSON array of {dataset, metric, value}
-- (ALGORITHM.md, "Model releases"). NULL means the card states none; nothing
-- is inferred or generated. Written by the model-releases ingest step, read
-- by /api/models for the iOS model page and its compare view.
-- Rollback: additive, so older code ignores the column; to remove it,
-- ALTER TABLE model_releases DROP COLUMN benchmarks.
ALTER TABLE model_releases ADD COLUMN benchmarks TEXT;
