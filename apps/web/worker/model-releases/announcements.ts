/**
 * The official announcement of a model (ALGORITHM.md, "Model releases"): the
 * lab's own release post. A URL counts only when its host is one of the
 * official hosts of the lab that trained the model, so an arXiv paper, a
 * GitHub repo, a Hugging Face model card or another lab's page never does.
 * `resolveAnnouncements` fills `model_releases.announcement_url` in the
 * ingest step, from the history source's link first, else from a stored item
 * on the lab's hosts whose title names the model. Nothing is searched on the
 * web and no model is called.
 */
import { modelNamePattern } from "../../src/lib/model-releases.js";
import { labId } from "./lines.js";
import { orgKey } from "./logos.js";

/** Official hosts of a lab, keyed by `labId`. A host matches itself and its subdomains. */
export const LAB_POST_HOSTS: Readonly<Record<string, readonly string[]>> = {
  openai: ["openai.com"],
  anthropic: ["anthropic.com"],
  google: [
    "blog.google",
    "deepmind.google",
    "research.google",
    "ai.google.dev",
    "googleblog.com",
  ],
  meta: ["ai.meta.com", "research.meta.ai", "ai.facebook.com", "about.fb.com"],
  mistral: ["mistral.ai"],
  xai: ["x.ai"],
  deepseek: ["deepseek.com"],
  qwen: ["qwenlm.github.io", "qwen.ai", "qwenlm.com"],
  microsoft: ["microsoft.ai", "microsoft.com"],
  nvidia: ["nvidia.com"],
  cohere: ["cohere.com"],
  moonshotai: ["moonshot.ai", "kimi.com"],
  zai: ["z.ai", "zhipuai.cn", "bigmodel.cn"],
  minimax: ["minimax.io", "minimaxi.com"],
  bytedance: ["seed.bytedance.com", "volcengine.com"],
  tencent: ["tencent.com"],
  apple: ["machinelearning.apple.com", "apple.com"],
  thinkingmachines: ["thinkingmachines.ai"],
  amazon: ["aws.amazon.com", "amazon.science"],
  ai21: ["ai21.com"],
  reka: ["reka.ai"],
  ibm: ["ibm.com"],
  stability: ["stability.ai"],
  blackforestlabs: ["bfl.ai", "blackforestlabs.ai"],
  baidu: ["baidu.com"],
};

const HF_HOST = "huggingface.co";
/** A lab with no entry above may still post on a host named after it (`elevenlabs.io`). */
const MIN_NAME_HOST_LEN = 4;

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

function hostIsOn(host: string, official: string): boolean {
  return host === official || host.endsWith(`.${official}`);
}

/**
 * Whether `url` is a post on an official host of the lab behind `org`: https,
 * more than a bare host, and either on the lab's hosts, a Hugging Face blog
 * post under the lab's own name (`huggingface.co/blog/<org>/...`), or, for a
 * lab with no entry, on a host named after the lab.
 */
export function isOfficialPost(org: string, url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" || parsed.pathname.length <= 1) return false;
  const host = parsed.hostname.toLowerCase();
  const lab = labId(org);
  if (hostIsOn(host, HF_HOST)) {
    const [, section, owner] = parsed.pathname.split("/");
    return (
      section === "blog" &&
      Boolean(owner) &&
      (labId(owner) === lab || lab === "huggingface")
    );
  }
  const hosts = LAB_POST_HOSTS[lab];
  if (hosts) return hosts.some((official) => hostIsOn(host, official));
  const named = orgKey(lab);
  return named.length >= MIN_NAME_HOST_LEN && squash(host).includes(named);
}

/** `LIKE` patterns matching every official host of every lab, for one query. */
const OFFICIAL_URL_PATTERNS = Object.values(LAB_POST_HOSTS)
  .flat()
  .flatMap((host) => [`https://${host}/%`, `https://%.${host}/%`]);

const DAY = 86400;
/** A post comes out around the release: a day before to two weeks after. */
const POST_EARLY_SEC = DAY;
const POST_LATE_SEC = 14 * DAY;
/** An unresolved model stops looking for a post in stored items after this long. */
const STORY_LOOKBACK_SEC = 200 * DAY;
const ITEM_LIMIT = 5000;
const UPDATE_BATCH = 100;

export const UNRESOLVED_ANNOUNCEMENTS_SQL = `SELECT key, name, family, org, released_at, source_url
FROM model_releases
WHERE announcement_url IS NULL`;

/** Items on an official host, not rejected, as the fallback reads them. */
export const OFFICIAL_ITEMS_SQL = `SELECT url, title, published_at
FROM items
WHERE status IN ('published', 'merged') AND published_at >= ?
  AND EXISTS (SELECT 1 FROM json_each(?) p WHERE items.url LIKE p.value)
ORDER BY published_at, id
LIMIT ?`;

export const SET_ANNOUNCEMENT_SQL =
  "UPDATE model_releases SET announcement_url = ? WHERE key = ? AND announcement_url IS NULL";

interface UnresolvedModel {
  key: string;
  name: string;
  family: string;
  org: string;
  released_at: number;
  source_url: string | null;
}

interface OfficialItem {
  url: string;
  title: string;
  published_at: number;
}

/**
 * Sets `announcement_url` on every model that has none and for which one is
 * found: its `source_url` when that is an official post, else the earliest
 * stored item on the lab's hosts, published from a day before the release to
 * two weeks after, whose title writes out the model's name or family
 * (`modelNamePattern`: a name with a letter and a digit, so `Flash` alone
 * never matches). A stored value is never replaced, so a rerun writes nothing
 * once every findable model has one. Returns how many rows were written.
 */
export async function resolveAnnouncements(
  db: D1Database,
  nowSec: number = Math.floor(Date.now() / 1000)
): Promise<number> {
  const { results } = await db
    .prepare(UNRESOLVED_ANNOUNCEMENTS_SQL)
    .all<UnresolvedModel>();
  const models = results ?? [];
  const found = new Map<string, string>();
  const open: UnresolvedModel[] = [];
  for (const model of models) {
    if (model.source_url && isOfficialPost(model.org, model.source_url))
      found.set(model.key, model.source_url);
    else open.push(model);
  }
  const recent = open.filter(
    (m) => m.released_at >= nowSec - STORY_LOOKBACK_SEC
  );
  if (recent.length) {
    const since =
      Math.min(...recent.map((m) => m.released_at)) - POST_EARLY_SEC;
    const items =
      (
        await db
          .prepare(OFFICIAL_ITEMS_SQL)
          .bind(since, JSON.stringify(OFFICIAL_URL_PATTERNS), ITEM_LIMIT)
          .all<OfficialItem>()
      ).results ?? [];
    for (const model of recent) {
      const patterns = [model.family, model.name]
        .map(modelNamePattern)
        .filter((p): p is RegExp => p !== null);
      if (!patterns.length) continue;
      const post = items.find(
        (item) =>
          item.published_at >= model.released_at - POST_EARLY_SEC &&
          item.published_at <= model.released_at + POST_LATE_SEC &&
          isOfficialPost(model.org, item.url) &&
          patterns.some((p) => p.test(item.title))
      );
      if (post) found.set(model.key, post.url);
    }
  }
  const set = db.prepare(SET_ANNOUNCEMENT_SQL);
  const changes = [...found].map(([key, url]) => set.bind(url, key));
  for (let i = 0; i < changes.length; i += UPDATE_BATCH)
    await db.batch(changes.slice(i, i + UPDATE_BATCH));
  return changes.length;
}
