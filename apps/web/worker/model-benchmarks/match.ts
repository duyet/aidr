/**
 * Which stored model a source's score belongs to. A source names a model by
 * its own name and organization (`Claude Opus 4.8` by `Anthropic`); a stored
 * model is `model_releases.org` and `name`. Both go through `modelIdentity`
 * (the lab, and the name with only letters and digits), the same rule the
 * history backfill uses to fold an Epoch model into a listing, so a model
 * matches here exactly when it is one row there. No fuzzy matching: a wrong
 * score under a model is worse than none.
 */
import { modelIdentity } from "../model-releases/lines.js";

export interface MatchableModel {
  key: string;
  org: string;
  name: string;
}

/** Keys of the stored models a source's (org, model) names. More than one
 *  when the same model is stored twice (a listing and a history row). */
export function modelMatcher(
  models: readonly MatchableModel[]
): (org: string, model: string) => string[] {
  const byIdentity = new Map<string, string[]>();
  for (const m of models) {
    const id = modelIdentity(m.org, m.name);
    byIdentity.set(id, [...(byIdentity.get(id) ?? []), m.key]);
  }
  return (org, model) => byIdentity.get(modelIdentity(org, model)) ?? [];
}
