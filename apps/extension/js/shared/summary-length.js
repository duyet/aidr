export const SUMMARY_LENGTHS = ["very_short", "short", "medium"];

function present(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  return trimmed || null;
}

export function pickSummary(versions, wanted) {
  const asked = present(versions?.[wanted]);
  if (asked) return { text: asked, length: wanted };
  const fallback = present(versions?.short);
  return fallback ? { text: fallback, length: "short" } : null;
}

export function storyVersions(story, lang) {
  return lang === "vi"
    ? {
        very_short: story?.summary_very_short_vi,
        short: story?.summary_vi,
        medium: story?.summary_medium_vi,
      }
    : {
        very_short: story?.summary_very_short,
        short: story?.summary,
        medium: story?.summary_medium,
      };
}
