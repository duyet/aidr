# Repo skills

One folder per skill, with a `SKILL.md` whose description is its trigger. The HyperFrames skills (`hyperframes*`, `media-use`, `motion-graphics`, `embedded-captions`, `faceless-explainer`, `general-video`, `music-to-video`, `pr-to-video`, `product-launch-video`, `remotion-to-hyperframes`, `slideshow`, `talking-head-recut`, `figma`) are vendored: `hyperframes skills install` overwrites them, so do not edit them here.

`aidr-explain-review` scores the Explain text (`story_explain` rows or on-device answers) with `apps/web/scripts/review/explain.ts` before `EXPLAIN_ENABLED` flips, the way `aidr-digest-review` does for the digest.

CI does not run their tests, because `.agents/skills` is not a workspace package. Run them by hand from the repo root with `node --test ".agents/skills/**/*.test.mjs"` (some need `ffmpeg`). Three files fail here because they assume the upstream HyperFrames checkout: `embedded-captions/scripts/make-theme.test.mjs`, `hyperframes-creative/scripts/package-loader.test.mjs` and `hyperframes-animation/scripts/package-loader.test.mjs`. Any other failure is real.
