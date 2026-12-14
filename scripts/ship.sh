#!/usr/bin/env bash
# Land work on master in one push. Master pushes deploy through
# .github/workflows/deploy-web.yml, so shipping is: merge, check once, push.
#
#   pnpm ship                 check and push what master already has
#   pnpm ship <branch>...     merge lane branches first (no PR per branch)
#
# Checks run once, on the files the whole batch changed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

[ "$(git branch --show-current)" = master ] || { echo "ship: run on master" >&2; exit 1; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "ship: commit or drop tracked changes first" >&2; exit 1; }

git pull -q --no-rebase --no-edit origin master
for branch in "$@"; do
  git merge -q --no-edit "$branch" || { git merge --abort; echo "ship: conflict merging $branch" >&2; exit 1; }
done

base=$(git merge-base origin/master HEAD)
changed=$(git diff --name-only --diff-filter=d "$base" HEAD)
[ -n "$changed" ] || { echo "ship: nothing to push"; exit 0; }

lintable=$(echo "$changed" | grep -E '\.(tsx?|jsx?|mjs|json|css|md)$' || true)
if [ -n "$lintable" ]; then
  # Lanes often leave a file unformatted or its imports unsorted; Biome's safe
  # fixes never change meaning, so apply them here instead of failing the batch.
  echo "$lintable" | xargs pnpm exec biome check --write >/dev/null 2>&1 || true
  if ! git diff --quiet -- $lintable; then
    git add -- $lintable
    git commit -q -m "style: apply Biome's safe fixes to this batch"
  fi
  echo "$lintable" | xargs pnpm exec biome check
fi

web=$(echo "$changed" | grep -E '^apps/web/.*\.(tsx?|jsx?)$' | sed 's#^apps/web/##' || true)
if [ -n "$web" ] || echo "$changed" | grep -qE '^packages/'; then
  pnpm --filter @aidr/web check-types
  [ -z "$web" ] || (cd apps/web && echo "$web" | xargs pnpm exec vitest related --run)
  # Whole-graph checks that no single changed file is "related" to.
  [ -z "$web" ] || (cd apps/web && pnpm exec vitest run src/routes/-route-tree-imports.test.ts src/lib/no-secret-literals.test.ts worker/__tests__/prompt-injection.test.ts worker/__tests__/llm-reader-data-callers.test.ts)
fi
if echo "$changed" | grep -qE '^(apps/web/migrations/|docs/decisions/migration-rollback\.md)'; then
  (cd apps/web && pnpm run check:migration-order && pnpm exec vitest run worker/__tests__/migration-rollback-notes.test.ts)
fi
# The validate gate fails a push whose client bundle grows past its budget, so
# catch it here: anything that can change the first load gets one build.
if echo "$changed" | grep -qE '^(apps/web/(src|package\.json|vite\.config)|packages/|pnpm-lock\.yaml)'; then
  (cd apps/web && pnpm run build >/dev/null && pnpm run check:bundle-budget)
fi
if echo "$changed" | grep -qE '^(apps/extension|packages/libs)/'; then
  pnpm --filter @aidr/extension test
fi

git push origin master
echo "ship: pushed $(git rev-parse --short HEAD); CI deploys it"
