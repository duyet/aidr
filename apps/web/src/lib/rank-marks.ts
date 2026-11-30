/** A story the reader had not seen in this day's list, or one that jumped up. */
export type RankMark = "new" | "up";

/**
 * Compare the last order the reader saw with the order on screen.
 * An empty previous list is the first look, and it stays quiet.
 * "up" is a jump of three places, or a story that entered the top five.
 */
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
