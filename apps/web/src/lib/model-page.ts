/**
 * The address of a model's page and whether search engines may index it. The
 * page (canonical link, robots) and `/sitemaps/models.xml` both ask this
 * function, so the sitemap lists exactly the pages that say "index me".
 */
import {
  bareFirst,
  listedKey,
  MODEL_STORY_LATE_SEC,
  type ModelReleaseRow,
  type ModelStoryCandidate,
  modelListIdentity,
  modelNamePattern,
  stated,
  storyNamesModel,
} from "./model-releases";

type StoryRow = Pick<ModelStoryCandidate, "title" | "published_at">;

/** A published story as the rule reads it. */
export interface ModelPageStory extends StoryRow {
  /** The title's letters and digits alone, see `hasStory`. */
  letters: string;
}

function lettersOf(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Stories made ready for `modelPageEntry`, in the order given. */
export function modelPageStories(rows: readonly StoryRow[]): ModelPageStory[] {
  return rows.map(({ title, published_at }) => ({
    title,
    published_at,
    letters: lettersOf(title),
  }));
}

export interface ModelPageEntry {
  /** The key whose page is canonical for every spelling and setting of the model. */
  key: string;
  /** False when the page says nothing the Models listing does not. */
  indexable: boolean;
}

/**
 * `rows`: every stored row of one model (`modelIdentity`), in any order.
 * `scored`: the keys with a benchmark score. `stories`: newest first, at
 * least the published ones from a day before its first row to a week after its
 * last.
 */
export function modelPageEntry(
  rows: readonly ModelReleaseRow[],
  scored: ReadonlySet<string>,
  stories: readonly ModelPageStory[]
): ModelPageEntry {
  const variants = bareFirst(
    [...rows].sort(
      (a, b) =>
        b.released_at - a.released_at ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
    )
  );
  return {
    key: listedKey(variants, (key) => scored.has(key)),
    indexable:
      variants.some((row) => scored.has(row.key)) ||
      Boolean(stated(variants, "description")) ||
      // One of the two alone is a line the listing already prints.
      (stated(variants, "price_in_per_m") !== null &&
        stated(variants, "context_tokens") !== null) ||
      hasStory(variants, stories),
  };
}

/**
 * A published story covers the model: its listing item's, or one that writes
 * out its name. `modelNamePattern` lets only signs and spaces stand between the
 * parts of a name, so a title it matches always holds the name's letters in a
 * row. That plain check comes first: compiling a pattern takes about 1 ms, and
 * the sitemap asks for some 1,800 models.
 */
function hasStory(
  rows: readonly ModelReleaseRow[],
  stories: readonly ModelPageStory[]
): boolean {
  const names = new Set<string>();
  for (const row of rows) {
    const family = modelListIdentity(row)?.family ?? row.family;
    if (row.story_id && storyNamesModel({ ...row, family })) return true;
    names.add(family).add(row.name);
  }
  const named = [...names].map((name) => ({ name, letters: lettersOf(name) }));
  const times = rows.map((row) => row.released_at);
  const from = Math.min(...times) - 86_400;
  const until = Math.max(...times) + MODEL_STORY_LATE_SEC;
  for (let i = firstBefore(stories, until); i < stories.length; i++) {
    const { published_at, title, letters } = stories[i];
    if (published_at < from) return false;
    if (
      named.some(
        (it) =>
          letters.includes(it.letters) && modelNamePattern(it.name)?.test(title)
      )
    )
      return true;
  }
  return false;
}

/** The index of the newest story published before `until`. */
function firstBefore(stories: readonly ModelPageStory[], until: number) {
  let low = 0;
  let high = stories.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (stories[mid].published_at < until) high = mid;
    else low = mid + 1;
  }
  return low;
}
