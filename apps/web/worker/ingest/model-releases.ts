import {
  resolveAnnouncementImages,
  resolveAnnouncements,
} from "../model-releases/announcements.js";
import { resolveAnyRouter } from "../model-releases/anyrouter.js";
import { discoverNewModels } from "../model-releases/discover.js";
import {
  describeModelSpecs,
  EMPTY_MODEL_SPECS,
  resolveModelSpecs,
} from "../model-releases/model-specs.js";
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
  const discovered = await safeStep(
    step,
    "model-discover",
    { inserted: 0, profiled: 0 },
    () => discoverNewModels(env.DB, Math.floor(Date.now() / 1000)),
    { steps }
  );
  recordStep(
    steps,
    "model-discover",
    `${discovered.inserted} new, ${discovered.profiled} profiles`
  );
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
  const specs = await safeStep(
    step,
    "model-specs",
    EMPTY_MODEL_SPECS,
    () => resolveModelSpecs(env.DB, Math.floor(Date.now() / 1000)),
    { steps }
  );
  recordStep(steps, "model-specs", describeModelSpecs(specs));
  const announcements = await safeStep(
    step,
    "model-announcements",
    { posts: 0, images: 0 },
    async () => ({
      posts: await resolveAnnouncements(env.DB),
      images: await resolveAnnouncementImages(env.DB),
    }),
    { steps }
  );
  recordStep(
    steps,
    "model-announcements",
    `${announcements.posts} posts, ${announcements.images} images`
  );
  await collectModelBenchmarks(ctx);
  return written;
}
