import { bumpContentVersion } from "../../src/lib/content-version.js";
import { SITE_URL } from "../../src/lib/site.js";
import { safeStep } from "../workflow-step.js";
import type { IngestContext } from "./context.js";

type SelfFetch = (request: Request) => Promise<Response>;

async function defaultEntrypoint(): Promise<SelfFetch> {
  const { exports } = (await import("cloudflare:workers")) as unknown as {
    exports?: { default?: { fetch: SelfFetch } };
  };
  const self = exports?.default;
  if (!self) throw new Error("no default entrypoint to call");
  return (request) => self.fetch(request);
}

export async function announceContentChange(
  ctx: IngestContext,
  name: string,
  bump: boolean,
  entrypoint: () => Promise<SelfFetch> = defaultEntrypoint
): Promise<void> {
  if (ctx.mode.dryRun) return;
  await safeStep(ctx.step, name, null, async () => {
    try {
      const self = await entrypoint();
      const response = await self(
        new Request(`${SITE_URL}/api/admin/content/changed`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ctx.env.NEWS_ADMIN_TOKEN}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ bump }),
        })
      );
      if (!response.ok) throw new Error(`status ${response.status}`);
    } catch (error) {
      console.warn(`content change not announced: ${(error as Error).message}`);
      if (bump) {
        await bumpContentVersion(
          ctx.env.DB,
          Math.floor(Date.now() / 1000)
        ).catch(() => null);
      }
    }
    return null;
  });
}
