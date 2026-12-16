/**
 * Built-in tools and project skills for the content review session
 * (scripts/claude-review.ts). Content changes stay on propose_fix and
 * apply_fix. Bash is not a way to edit the site.
 */
export const REVIEW_BUILTIN_TOOLS = [
  "Bash",
  "Read",
  "Grep",
  "Glob",
  "WebSearch",
  "WebFetch",
] as const;

export const REVIEW_SKILLS = [
  "aidr-edition-review",
  "aidr-unslop",
  "aidr-vi-translation",
  "aidr-content-review",
  "aidr-content-review-verify",
] as const;

export const REVIEW_DISALLOWED_TOOLS = [
  "Edit",
  "Write",
  "NotebookEdit",
] as const;
