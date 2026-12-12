export type RankMark = "new" | "up";

export function rankMarks(
  previous: readonly string[],
  current: readonly string[]
): Map<string, RankMark> {
  const marks = new Map<string, RankMark>();
  if (previous.length === 0) return marks;
  const before = new Map(previous.map((id, index) => [id, index]));
  current.forEach((id, index) => {
    const was = before.get(id);
    if (was === undefined) {
      marks.set(id, "new");
      return;
    }
    const rose = was - index;
    const enteredTop = was >= 5 && index < 5;
    if (rose >= 3 || enteredTop) marks.set(id, "up");
  });
  return marks;
}
