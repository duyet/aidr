import type { WorkflowStep } from "cloudflare:workers";
import {
  engineInterruptionReason,
  isProviderFailure,
  reportPipelineException,
} from "./bugsink.js";
import { flushLlmCallWrites, withRunLlmCallLogger } from "./llm-call-log.js";
import { isMediaManifestSchemaError } from "./media-schema.js";
import { type RunStepInfo, recordStep } from "./run-stats.js";
import { sanitizeError } from "./telemetry-safe.js";
import type { Env } from "./types.js";

type StepRetryConfig = {
  retries: {
    limit: number;
    delay: number;
    backoff?: "linear" | "exponential" | "constant";
  };
  timeout?: string;
};

interface StepOptions {
  config?: StepRetryConfig;
  steps?: RunStepInfo[];
  rethrowErrors?: boolean;
}

export function safeErrorMessage(error: unknown): string {
  return sanitizeError(error)?.message ?? "unknown error";
}

export async function safeStep<T>(
  step: WorkflowStep,
  name: string,
  fallback: T,
  closure: () => Promise<T>,
  options: StepOptions = {}
): Promise<T> {
  const { config, steps, rethrowErrors = false } = options;
  try {
    const result = config
      ? await (
          step.do as (
            name: string,
            config: StepRetryConfig,
            fn: () => Promise<T>
          ) => Promise<T>
        )(name, config, closure)
      : await (step.do as (name: string, fn: () => Promise<T>) => Promise<T>)(
          name,
          closure
        );
    return result;
  } catch (error) {
    if (rethrowErrors || isMediaManifestSchemaError(error)) throw error;
    const interruption = engineInterruptionReason(error);
    if (interruption) {
      if (steps) recordStep(steps, name, "interrupted", interruption);
      console.warn(
        `${name} step interrupted by the workflow engine: ${interruption}`
      );
      return fallback;
    }
    const providerFailure = isProviderFailure(error);
    const log = providerFailure ? console.warn : console.error;
    log(`${name} step failed:`, safeErrorMessage(error));
    if (steps && !providerFailure) {
      recordStep(steps, name, "failed", safeErrorMessage(error));
    }
    await reportPipelineException(error, { step: name, kind: "exception" });
    return fallback;
  }
}

export async function llmStep<T>(
  step: WorkflowStep,
  env: Env,
  runId: string,
  name: string,
  fallback: T,
  closure: () => Promise<T>,
  options?: StepOptions
): Promise<T> {
  return safeStep(
    step,
    name,
    fallback,
    async () => {
      try {
        return await withRunLlmCallLogger(env, runId, closure);
      } finally {
        await flushLlmCallWrites();
      }
    },
    options
  );
}
