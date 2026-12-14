export interface ReaderFeatures {
  summaryLengths: boolean;
}

export function readerFeatures(
  env: { SUMMARY_LENGTHS_ENABLED?: string } | undefined
): ReaderFeatures {
  return { summaryLengths: env?.SUMMARY_LENGTHS_ENABLED === "1" };
}
