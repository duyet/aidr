/** Same rule as the site: first look is quiet, then new rows and big climbs. */
export function rankMarks(previous, current) {
  const marks = new Map();
  if (!previous.length) return marks;
  const before = new Map(previous.map((id, index) => [id, index]));
  current.forEach((id, index) => {
    const was = before.get(id);
    if (was === undefined) {
      marks.set(id, "new");
      return;
    }
    const rose = was - index;
    if (rose >= 3 || (was >= 5 && index < 5)) marks.set(id, "up");
  });
  return marks;
}

const storageKey = (date) => `aidr.ranks.${date}`;

/** Read the last order. The same order keeps the marks already shown. */
export function loadRankMarks(date, ids) {
  if (!date || typeof localStorage === "undefined") return new Map();
  let saved = { ids: [], marks: {} };
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(date)) || "null");
    if (parsed && Array.isArray(parsed.ids)) saved = parsed;
  } catch {
    saved = { ids: [], marks: {} };
  }
  const same =
    saved.ids.length === ids.length &&
    saved.ids.every((id, index) => id === ids[index]);
  if (same) return new Map(Object.entries(saved.marks || {}));
  const marks = rankMarks(saved.ids, ids);
  localStorage.setItem(
    storageKey(date),
    JSON.stringify({ ids, marks: Object.fromEntries(marks) })
  );
  return marks;
}
