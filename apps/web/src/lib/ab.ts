import { onHumanAction } from "./analytics/human";

/**
 * Website design tests. Version "a" is the site as it is; "b" is the change.
 * Each browser draws its versions once and keeps them, and is counted only
 * after a person acts on the page. `people` is how many visitors the test
 * needs, both versions together, to see the hoped-for change with 80% power.
 * It is fixed before the test starts: reading a winner earlier is guessing.
 *
 * To end a test, build the winner into the page and delete its line here.
 */
export const AB_TESTS = {
  /** Phones: the brief's sentence under each headline (b), or headlines only. */
  sentence: { goal: "story", people: 2_500 },
  /** The topics panel after the first opened story (b), or at once. */
  topics: { goal: "topics", people: 2_900 },
  /** The weekly sign-up under the brief too (b), or only on Weeks. */
  weekly: { goal: "signup", people: 7_600 },
} as const;

/**
 * iPhone design tests, counted in the same table. The app draws and counts them
 * (`AIDRKit/ABTest.swift`), so `AB_SCRIPT` must not. `ios-ab.test.ts` keeps the
 * two lists equal.
 */
export const IOS_AB_TESTS = {
  /** The brief's sentence under each headline on Today (b), or headlines only.
   *  800 is enough to see 50% become 60%; the app has no baseline yet. */
  ios_sentence: { goal: "story", people: 800 },
} as const;

export type AbTest = keyof typeof AB_TESTS;
export type AnyAbTest = AbTest | keyof typeof IOS_AB_TESTS;
export type AbGoal = (typeof AB_TESTS)[AbTest]["goal"];
export type AbVariant = "a" | "b";
export type AbEvent = "seen" | "goal";

const KEY = "aidr-ab";
export const STORY_OPENED = "aidr-story-opened";

type Saved = { [T in AbTest]?: { v: AbVariant; seen?: 1; goal?: 1 } } & {
  opened?: 1;
};

const NAMES = Object.keys(AB_TESTS) as AbTest[];

/** Runs in <head>, so the page paints once, in the right version. */
export const AB_SCRIPT = `try{var k="${KEY}",s=JSON.parse(localStorage.getItem(k)||"{}"),b=${JSON.stringify(NAMES)}.filter(function(t){return(s[t]=s[t]||{v:Math.random()<.5?"a":"b"}).v=="b"});localStorage.setItem(k,JSON.stringify(s));document.documentElement.dataset.ab=b.join(" ")}catch(e){}`;

export const AB_STYLE =
  "@media(max-width:699px){[data-ab~=sentence] .ab-sentence{display:-webkit-box}}[data-ab~=weekly] .ab-weekly{display:block}";

function load(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
  } catch {
    return null;
  }
}

function save(saved: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

export function abVariant(test: AbTest): AbVariant {
  return load()?.[test]?.v ?? "a";
}

export function storyOpened(): boolean {
  return Boolean(load()?.opened);
}

function count(test: AbTest, event: AbEvent): void {
  const saved = load();
  const mine = saved?.[test];
  if (!saved || !mine || mine[event]) return;
  if (event === "goal" && !mine.seen) return;
  mine[event] = 1;
  if (!save(saved)) return;
  const body = JSON.stringify({ test, variant: mine.v, event });
  fetch("/api/ab", { method: "POST", body, keepalive: true }).catch(() => {});
}

/**
 * Count this browser in a test once a person acts. With a `spot`, it also has
 * to come into view first. Returns the clean-up.
 */
export function abSeen(test: AbTest, spot?: Element | null): () => void {
  let watcher: IntersectionObserver | undefined;
  const stop = onHumanAction(() => {
    if (!spot) return count(test, "seen");
    watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watcher?.disconnect();
      count(test, "seen");
    });
    watcher.observe(spot);
  });
  return () => {
    stop();
    watcher?.disconnect();
  };
}

export function abGoal(goal: AbGoal): void {
  if (goal === "story") {
    const saved = load();
    if (saved && !saved.opened && save({ ...saved, opened: 1 })) {
      window.dispatchEvent(new Event(STORY_OPENED));
    }
  }
  for (const test of NAMES) {
    if (AB_TESTS[test].goal === goal) count(test, "goal");
  }
}
