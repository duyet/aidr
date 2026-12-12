import type { Env } from "../types.js";
import {
  JEV_PANEL_MIN_MODEL_FAMILIES,
  JEV_PANEL_MIN_QUORUM,
  JEV_PANEL_MIN_ROLES,
  type JevJudgeSlot,
  type JevModelIdentity,
  type JevPanelConfig,
  type JevRole,
} from "./core.js";

export type JevPanelFailMode = "open" | "closed";

export interface JevPanelWorkflowConfig {
  readonly enabled: boolean;
  readonly panel: JevPanelConfig | null;
  readonly failMode: JevPanelFailMode;
  readonly reason: string;
  readonly chains: readonly (readonly string[])[];
}

const TRUTHY = new Set(["1", "true", "yes", "on", "enabled"]);
export const FALSY = new Set(["0", "false", "no", "off", "disabled", ""]);

const CONCRETE_MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;

const ROUTER_ALIASES = new Set([
  "anyrouter/auto",
  "auto",
  "anyrouter/auto:free",
]);

const JEV_PANEL_SLOT_ROLES = ["relevance", "source_quality"] as const;

export type JevPanelPurpose = "score" | "translation";

type JevPanelModelEnvKey =
  | "JEV_PANEL_RELEVANCE_MODEL"
  | "JEV_PANEL_SOURCE_QUALITY_MODEL"
  | "JEV_PANEL_SAFETY_MODEL"
  | "JEV_PANEL_TRANSLATION_FIDELITY_MODEL";

export const JEV_PANEL_ROLE_ENV_KEY: Record<JevRole, JevPanelModelEnvKey> = {
  relevance: "JEV_PANEL_RELEVANCE_MODEL",
  source_quality: "JEV_PANEL_SOURCE_QUALITY_MODEL",
  safety: "JEV_PANEL_SAFETY_MODEL",
  translation_fidelity: "JEV_PANEL_TRANSLATION_FIDELITY_MODEL",
};

const PURPOSE_ROLES: Record<
  JevPanelPurpose,
  {
    readonly required: readonly JevRole[];
    readonly optional: readonly JevRole[];
  }
> = {
  score: { required: JEV_PANEL_SLOT_ROLES, optional: ["safety"] },
  translation: { required: ["translation_fidelity", "safety"], optional: [] },
};

function parseJevPanelChain(spec: string | undefined): string[] {
  return (spec ?? "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
}

export function jevPanelModelFamily(modelId: string): string {
  const slash = modelId.indexOf("/");
  return slash > 0
    ? modelId.slice(0, slash).toLowerCase()
    : modelId.toLowerCase();
}

function isConcreteJudgeModel(model: string): boolean {
  return (
    CONCRETE_MODEL_ID.test(model) && !ROUTER_ALIASES.has(model.toLowerCase())
  );
}

function boundedInt(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number((raw ?? "").trim());
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function unusable(
  failMode: JevPanelFailMode,
  reason: string
): JevPanelWorkflowConfig {
  return { enabled: true, panel: null, failMode, reason, chains: [] };
}

function disabled(reason: string): JevPanelWorkflowConfig {
  return {
    enabled: false,
    panel: null,
    failMode: "open",
    reason,
    chains: [],
  };
}

export function resolveJevPanelWorkflowConfig(
  env: Pick<
    Env,
    | "JEV_PANEL_ENABLED"
    | JevPanelModelEnvKey
    | "JEV_PANEL_QUORUM"
    | "JEV_PANEL_DEBATE"
    | "JEV_PANEL_FAIL_MODE"
  >,
  categoryOptions: readonly string[] = [],
  purpose: JevPanelPurpose = "score"
): JevPanelWorkflowConfig {
  const flag = (env.JEV_PANEL_ENABLED ?? "").trim().toLowerCase();
  if (FALSY.has(flag)) {
    return disabled("JEV_PANEL_ENABLED is off");
  }
  if (!TRUTHY.has(flag)) {
    return disabled("JEV_PANEL_ENABLED is not set");
  }

  const failMode: JevPanelFailMode =
    (env.JEV_PANEL_FAIL_MODE ?? "").trim().toLowerCase() === "closed"
      ? "closed"
      : "open";

  const chainFor = (role: JevRole) =>
    parseJevPanelChain(env[JEV_PANEL_ROLE_ENV_KEY[role]]);
  const seats = PURPOSE_ROLES[purpose];
  const unconfigured = seats.required.find((role) => !chainFor(role)[0]);
  if (unconfigured) {
    return unusable(
      failMode,
      `${JEV_PANEL_ROLE_ENV_KEY[unconfigured]} is not configured`
    );
  }
  const roles: JevRole[] = [
    ...seats.required,
    ...seats.optional.filter((role) => chainFor(role).length > 0),
  ];
  const chains = roles.map(chainFor);
  const primary = chains.map((chain) => chain[0] ?? "");
  const nonConcrete = primary.findIndex(
    (model) => !isConcreteJudgeModel(model)
  );
  if (nonConcrete !== -1) {
    return unusable(
      failMode,
      `${JEV_PANEL_ROLE_ENV_KEY[roles[nonConcrete]]} is not a concrete model id`
    );
  }
  if (new Set(primary).size !== primary.length) {
    return unusable(failMode, "two judge roles resolve to the same model id");
  }
  const families = primary.map(jevPanelModelFamily);
  const required = seats.required.length;
  if (new Set(families.slice(0, required)).size < required) {
    return unusable(
      failMode,
      "two required judge roles resolve to the same model family"
    );
  }

  const prefix = purpose === "score" ? "score" : "translate";
  const panelId = `${prefix}-${[...new Set(families)].join("+")}`;
  const slots: JevJudgeSlot[] = roles.map((role, index) => ({
    id: role,
    role,
    promptKey: `${prefix}.${role}.v1`,
    model: jevPanelModelIdentity(primary[index]),
  }));

  const panel: JevPanelConfig = {
    panelId,
    judges: slots,
    quorum: boundedInt(
      env.JEV_PANEL_QUORUM,
      JEV_PANEL_MIN_QUORUM,
      JEV_PANEL_MIN_QUORUM,
      slots.length
    ),
    categoryOptions: [...categoryOptions],
    minDistinctModelFamilies: JEV_PANEL_MIN_MODEL_FAMILIES,
    minDistinctRoles: JEV_PANEL_MIN_ROLES,
    debate: {
      maxRounds: (env.JEV_PANEL_DEBATE ?? "").trim() === "1" ? 1 : 0,
      disagreementThreshold: 0.5,
    },
  };

  return { enabled: true, panel, failMode, reason: "", chains };
}

export const JEV_PANEL_MODEL_VERSION_LABEL = "anyrouter";

export function jevPanelModelIdentity(modelId: string): JevModelIdentity {
  return {
    family: jevPanelModelFamily(modelId),
    id: modelId,
    version: JEV_PANEL_MODEL_VERSION_LABEL,
  };
}
