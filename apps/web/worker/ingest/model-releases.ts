import { resolveAnnouncements } from "../model-releases/announcements.js";
import { resolveAnyRouter } from "../model-releases/anyrouter.js";
import { resolveOrgAvatars } from "../model-releases/org-avatars.js";
import { releaseFactsOf, writeModelReleases } from "../model-releases/store.js";
import { recordStep } from "../run-stats.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";
import type { FetchedSource } from "./fetch.js";
import { collectModelBenchmarks } from "./model-benchmarks.js";

export async function collectModelReleases(
  ctx: IngestContext,
  fetchedBySource: readonly FetchedSource[]
): Promise<number> {
  const { step, env, steps } = ctx;
  const written = await safeStep(
    step,
    "model-releases",
    0,
    () =>
      writeModelReleases(
        env.DB,
        releaseFactsOf(fetchedBySource),
        Math.floor(Date.now() / 1000)
      ),
    { steps }
  );
  recordStep(steps, "model-releases", `${written} upserted`);
  const avatars = await safeStep(
    step,
    "model-org-avatars",
    0,
    () => resolveOrgAvatars(env.DB, Math.floor(Date.now() / 1000)),
    { steps }
  );
  recordStep(steps, "model-org-avatars", `${avatars} resolved`);
  const anyrouter = await safeStep(
    step,
    "model-anyrouter",
    0,
    () => resolveAnyRouter(env.DB),
    { steps }
  );
  recordStep(steps, "model-anyrouter", `${anyrouter} updated`);
  const announcements = await safeStep(
    step,
    "model-announcements",
    0,
    () => resolveAnnouncements(env.DB),
    { steps }
  );
  recordStep(steps, "model-announcements", `${announcements} found`);
  await collectModelBenchmarks(ctx);
  return written;
}
