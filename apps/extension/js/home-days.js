/*
 * Which days the new tab shows. The digest carries a few recent days; the
 * reader's "days shown" pref says how many open with the page, and each press
 * of Load more adds one earlier day. Pure, so tests need no DOM.
 */

/**
 * Newest first: the first `initial` digest days plus the days Load more
 * fetched. A refresh can bring in a new day and push one out of the opening
 * set, so digest days down to the oldest loaded day stay too.
 */
export function homeDays(digestDays, loadedDays, initial) {
  const loaded = new Set(loadedDays.map((day) => day.date));
  const oldest = loadedDays.reduce(
    (min, day) => (!min || day.date < min ? day.date : min),
    ""
  );
  const kept = digestDays.filter(
    (day, i) =>
      !loaded.has(day.date) && (i < initial || (oldest && day.date >= oldest))
  );
  return [...kept, ...loadedDays].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** The date the next Load more asks to go before. "" when nothing is dated.
 *  `stepped` is a cursor already moved past a run of empty days. */
export function loadCursor(shownDays, stepped = "") {
  const last = shownDays.at(-1)?.date || "";
  return stepped && last && stepped < last ? stepped : last;
}
