import type { ClusterGateTally } from "./cluster-gate.js";
import type { ClusterRefTally } from "./cluster-refs.js";
import type { SourceRunHealth } from "./source-health.js";
import { emptySourceHealth } from "./source-health.js";
import { sanitizeRunStats } from "./telemetry-safe.js";
import type { ViEnglishTally } from "./translation-english.js";

export interface RunStepInfo {
  name: string;
  action: string;
  reason?: string;
}

export interface RunStats {
  bySource: Record<string, number>;
  sourceHealth?: Record<string, SourceRunHealth>;
  steps: RunStepInfo[];
  new: number;
  merged: number;
  rejected: number;
  published: number;
  tokens: number;
  backfilledSummaries: number;
  backfilledTranslations: number;
  viEnglish?: ViEnglishTally;
  clusterGate?: ClusterGateTally;
  clusterRefs?: ClusterRefTally;
  qaRated: number;
  qaAdjusted: number;
  suggestionsReviewed: number;
  submissionsReviewed: number;
  tldrGenerated: boolean;
  emailsSent: number;
  notified: Record<string, number>;
  notifyReason: Record<string, unknown>;
  alerts?: string[];
  mode?: "dry-run";
  selectedSteps?: string[];
  tldrPreview?: { bullets: number; en: string[]; vi: string[] };
  weeklyPreview?: {
    week: string;
    stories: number;
    intro_en: string | null;
    intro_vi: string | null;
    en: string[];
    vi: string[];
  };
}

export function buildRunStats(partial: Partial<RunStats> = {}): RunStats {
  return {
    bySource: partial.bySource ?? {},
    ...(partial.sourceHealth ? { sourceHealth: partial.sourceHealth } : {}),
    steps: partial.steps ?? [],
    new: partial.new ?? 0,
    merged: partial.merged ?? 0,
    rejected: partial.rejected ?? 0,
    published: partial.published ?? 0,
    tokens: partial.tokens ?? 0,
    backfilledSummaries: partial.backfilledSummaries ?? 0,
    backfilledTranslations: partial.backfilledTranslations ?? 0,
    ...(partial.viEnglish && Object.keys(partial.viEnglish).length
      ? { viEnglish: partial.viEnglish }
      : {}),
    ...(partial.clusterGate && Object.keys(partial.clusterGate).length
      ? { clusterGate: partial.clusterGate }
      : {}),
    ...(partial.clusterRefs && Object.keys(partial.clusterRefs).length
      ? { clusterRefs: partial.clusterRefs }
      : {}),
    qaRated: partial.qaRated ?? 0,
    qaAdjusted: partial.qaAdjusted ?? 0,
    suggestionsReviewed: partial.suggestionsReviewed ?? 0,
    submissionsReviewed: partial.submissionsReviewed ?? 0,
    tldrGenerated: partial.tldrGenerated ?? false,
    emailsSent: partial.emailsSent ?? 0,
    notified: partial.notified ?? {},
    notifyReason: partial.notifyReason ?? {},
    ...(partial.alerts?.length ? { alerts: partial.alerts } : {}),
    ...(partial.mode ? { mode: partial.mode } : {}),
    ...(partial.selectedSteps ? { selectedSteps: partial.selectedSteps } : {}),
    ...(partial.tldrPreview ? { tldrPreview: partial.tldrPreview } : {}),
    ...(partial.weeklyPreview ? { weeklyPreview: partial.weeklyPreview } : {}),
  };
}

export function serializeRunStats(stats: RunStats): string {
  return JSON.stringify(sanitizeRunStats(stats));
}

export function recordStep(
  steps: RunStepInfo[],
  name: string,
  action: string,
  reason?: string
): void {
  try {
    steps.push({ name, action, reason });
  } catch {}
}

export function recordSourceHealth(
  health: Record<string, SourceRunHealth>,
  sourceId: string,
  patch: Partial<SourceRunHealth>
): SourceRunHealth {
  const current = health[sourceId] ?? emptySourceHealth();
  const next: SourceRunHealth = { ...current, ...patch };
  health[sourceId] = next;
  return next;
}
