import type { StoryOgImage } from "./story-og";

export interface DayCardStory {
  id: string;
  rank: number;
  title: string;
  kicker: string;
  image: StoryOgImage | null;
}

export type DayCardLayout =
  /** No story yet. `pending`: today, the first stories are still coming. */
  | { variant: "empty"; pending: boolean }
  | { variant: "single"; lead: DayCardStory }
  | { variant: "split"; pair: readonly [DayCardStory, DayCardStory] }
  /** Photos are scarce: the lead with its photo, the rest as a ruled list. */
  | { variant: "lead-list"; lead: DayCardStory; rows: DayCardStory[] }
  /** Photo-rich: the lead large, the next photo stories as smaller tiles,
   *  any later stories as list rows. */
  | {
      variant: "mosaic";
      lead: DayCardStory;
      tiles: DayCardStory[];
      rows: DayCardStory[];
    }
  /** The lead has no photo: a typographic poster of the day's headlines. */
  | { variant: "headlines"; lead: DayCardStory; rows: DayCardStory[] };

type DayCardVariant = DayCardLayout["variant"];

interface DayCardShape {
  stories: number;
  photoRun: number;
  today: boolean;
}

function dayCardShape(
  stories: readonly DayCardStory[],
  today: boolean
): DayCardShape {
  const firstWithout = stories.findIndex((s) => !s.image);
  return {
    stories: stories.length,
    photoRun: firstWithout < 0 ? stories.length : firstWithout,
    today,
  };
}

type FourTilesFit = (tiles: readonly DayCardStory[]) => boolean;

function mosaicTileCount(
  rest: readonly DayCardStory[],
  photoRun: number,
  fourTilesFit: FourTilesFit
): number {
  return photoRun - 1 >= 4 && fourTilesFit(rest.slice(0, 4)) ? 4 : 2;
}

interface VariantRule {
  variant: DayCardVariant;
  when: (shape: DayCardShape) => boolean;
  assign: (
    stories: readonly DayCardStory[],
    shape: DayCardShape,
    fourTilesFit: FourTilesFit
  ) => DayCardLayout;
}

const DAY_CARD_VARIANTS: readonly VariantRule[] = [
  {
    variant: "empty",
    when: (s) => s.stories === 0,
    assign: (_, s) => ({ variant: "empty", pending: s.today }),
  },
  {
    variant: "single",
    when: (s) => s.stories === 1,
    assign: ([lead]) => ({ variant: "single", lead }),
  },
  {
    variant: "headlines",
    when: (s) => s.photoRun === 0,
    assign: ([lead, ...rows]) => ({ variant: "headlines", lead, rows }),
  },
  {
    variant: "split",
    when: (s) => s.stories === 2 && s.photoRun === 2,
    assign: ([a, b]) => ({ variant: "split", pair: [a, b] }),
  },
  {
    variant: "mosaic",
    when: (s) => s.photoRun >= 3,
    assign: ([lead, ...rest], s, fourTilesFit) => {
      const tileCount = mosaicTileCount(rest, s.photoRun, fourTilesFit);
      return {
        variant: "mosaic",
        lead,
        tiles: rest.slice(0, tileCount),
        rows: rest.slice(tileCount),
      };
    },
  },
  {
    variant: "lead-list",
    when: () => true,
    assign: ([lead, ...rows]) => ({ variant: "lead-list", lead, rows }),
  },
];

export function chooseDayCardLayout(
  stories: readonly DayCardStory[],
  today: boolean,
  fourTilesFit: FourTilesFit
): DayCardLayout {
  const shape = dayCardShape(stories, today);
  const rule = DAY_CARD_VARIANTS.find((r) => r.when(shape));
  return (rule as VariantRule).assign(stories, shape, fourTilesFit);
}

export function layoutStories(layout: DayCardLayout): DayCardStory[] {
  switch (layout.variant) {
    case "empty":
      return [];
    case "single":
      return [layout.lead];
    case "split":
      return [...layout.pair];
    case "mosaic":
      return [layout.lead, ...layout.tiles, ...layout.rows];
    case "lead-list":
    case "headlines":
      return [layout.lead, ...layout.rows];
  }
}
