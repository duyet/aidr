export const MEDIA_MANIFEST_MIGRATION = "0024_item_media_manifest.sql";
export const TRANSLATION_REVIEW_MIGRATION = "0023_translation_reviews.sql";
export const RUN_IDENTITY_MIGRATION = "0025_llm_call_run_identity.sql";
export const TRANSLATION_REVIEW_HARDENING_MIGRATION =
  "0025_translation_review_hardening.sql";

export function isMediaManifestSchemaError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /(?:no such|has no|unknown) column(?:\s+named)?:?\s*media_manifest/i.test(
    message
  );
}
