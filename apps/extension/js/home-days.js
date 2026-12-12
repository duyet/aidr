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

export function loadCursor(shownDays, stepped = "") {
  const last = shownDays.at(-1)?.date || "";
  return stepped && last && stepped < last ? stepped : last;
}
