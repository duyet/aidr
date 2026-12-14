import { describe, expect, it } from "vitest";
import { readerFeatures } from "./features";

describe("readerFeatures", () => {
  it('turns summaryLengths on only for "1", like /api/feed does', () => {
    expect(readerFeatures({ SUMMARY_LENGTHS_ENABLED: "1" })).toEqual({
      summaryLengths: true,
    });
    for (const off of [undefined, "", "0", "true"]) {
      expect(readerFeatures({ SUMMARY_LENGTHS_ENABLED: off })).toEqual({
        summaryLengths: false,
      });
    }
    expect(readerFeatures(undefined)).toEqual({ summaryLengths: false });
  });
});
