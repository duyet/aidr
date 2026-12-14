import { createServerFn } from "@tanstack/react-start";
import { type ReaderFeatures, readerFeatures } from "./features";

export const fetchFeatures = createServerFn({ method: "GET" }).handler(
  async (): Promise<ReaderFeatures> => {
    try {
      const { env } = await import("cloudflare:workers");
      return readerFeatures(env as { SUMMARY_LENGTHS_ENABLED?: string });
    } catch {
      return readerFeatures(undefined);
    }
  }
);
