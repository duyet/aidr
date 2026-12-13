-- The avatar of a Hugging Face organization, resolved by the model-releases
-- ingest step (worker/model-releases/org-avatars.ts) so /api/models can give
-- the iOS Models timeline a logo for an organization that has no curated mark
-- (worker/model-releases/logos.ts) without asking Hugging Face per request.
-- org is the lowercased organization name. avatar_url is the content-addressed
-- cdn-avatars.huggingface.co URL, or NULL when Hugging Face has no such
-- organization (a person, a deleted account): the miss is stored too, so it is
-- retried after the retry window and not on every run.
-- Rollback: additive, so older code ignores the table; to remove it,
-- DROP TABLE hf_org_avatars.
CREATE TABLE IF NOT EXISTS hf_org_avatars (
  org TEXT PRIMARY KEY,
  avatar_url TEXT,
  checked_at INTEGER NOT NULL
);
