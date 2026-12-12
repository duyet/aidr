/**
 * @vitest-environment happy-dom
 *
 * Contrast regression for the design tokens in `packages/ui/tokens.css` and
 * the reader swatches in `src/styles.css` (issue #228).
 *
 * Muted text used to be produced with a Tailwind `opacity-*` utility on an
 * already-themed color. Opacity is a compositing step applied *after* color
 * resolution, so it blended the text toward whatever surface was behind it —
 * including the per-user reader background (`data-reader-bg`, see
 * `src/lib/prefs.ts` and `.app-shell` in `src/styles.css`) — producing a pair
 * that no token declared and no test could assert. These tests parse the
 * tokens out of the stylesheet and check the rendered pairs instead:
 *
 *  - every `data-reader-bg` value (parsed from the `ReaderBg` union in
 *    `prefs.ts`) in every theme the app can paint it in, never just the
 *    default background;
 *  - WCAG 2.2 AA for text (4.5:1) and AA large text / non-text UI boundaries
 *    (3:1);
 *  - the visual hierarchy the muted styling exists for: the quiet count stays
 *    quieter than the label it sits next to;
 *  - a deliberately broken fixture, because a contrast test that cannot fail
 *    is not a test.
 *
 * `category-contrast.test.ts` keeps covering the category accent surfaces; this
 * file covers the token layer those mixes are built on.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyReaderTheme, type ReaderBg } from "./prefs";
import { TOPIC_COLOR_PALETTE } from "./topic-color";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "../styles.css"), "utf8");
const tokensCss = readFileSync(
  join(here, "../../../../packages/ui/tokens.css"),
  "utf8"
);
const prefsSource = readFileSync(join(here, "prefs.ts"), "utf8");

const AA_TEXT = 4.5;
const AA_LARGE_OR_NON_TEXT = 3;

type Tokens = Record<string, string>;

function parseTokens(blockSource: string): Tokens {
  const tokens: Tokens = {};
  for (const match of blockSource.matchAll(
    /--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g
  )) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

function blockOf(source: string, selector: string): string {
  const start = source.indexOf(selector);
  if (start < 0) throw new Error(`selector ${selector} missing`);
  return source.slice(
    source.indexOf("{", start) + 1,
    source.indexOf("}", start)
  );
}

function blockAt(selector: string): string {
  return blockOf(tokensCss, selector);
}

const lightTokens = parseTokens(blockAt(":root {"));
const darkTokens = parseTokens(blockAt(".dark {"));

const newspaperCss = readFileSync(
  join(here, "../../../../packages/ui/themes/newspaper.css"),
  "utf8"
);
const paperLight = {
  ...lightTokens,
  ...parseTokens(blockOf(newspaperCss, 'html[data-skin="newspaper"] {')),
};
const paperDark = {
  ...darkTokens,
  ...parseTokens(blockOf(newspaperCss, 'html[data-skin="newspaper"].dark {')),
};

const readerOverrides: Record<string, Tokens> = {};
for (const match of css.matchAll(
  /\.app-shell\[data-reader-bg="([a-z]+)"\]\s*\{([^}]*)\}/g
)) {
  readerOverrides[match[1]] = parseTokens(match[2]);
}

const readerBackgrounds = (
  prefsSource.match(/export type ReaderBg =([^;]+);/)?.[1].match(/"[a-z]+"/g) ??
  []
).map((quoted) => quoted.replaceAll('"', "")) as ReaderBg[];

type Theme = "light" | "dark";

interface Combination {
  theme: Theme;
  background: ReaderBg;
}

const COMBINATIONS: Combination[] = [
  { theme: "light", background: "default" },
  { theme: "light", background: "cream" },
  { theme: "light", background: "gray" },
  { theme: "dark", background: "default" },
  { theme: "dark", background: "dark" },
  { theme: "dark", background: "black" },
];

function themeTokens(theme: Theme, background: ReaderBg): Tokens {
  return {
    ...(theme === "light" ? lightTokens : darkTokens),
    ...readerOverrides[background],
  };
}

function rgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function blend(foreground: string, background: string, amount: number): string {
  const [first, second] = [rgb(foreground), rgb(background)];
  return `#${first
    .map((value, index) =>
      Math.round(value * amount + second[index] * (1 - amount))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

function relativeLuminance(hex: string): number {
  const channel = (value: number): number => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const [red, green, blue] = rgb(hex);
  return (
    0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
  );
}

function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function colorMix(a: string, b: string, percent: number): string {
  return blend(a, b, percent / 100);
}

function separation(color: string, background: string): number {
  return Math.abs(relativeLuminance(color) - relativeLuminance(background));
}

interface Surface {
  name: string;
  background: string;
  foreground: string;
}

function surfacesFor(combination: Combination): Surface[] {
  const tokens = themeTokens(combination.theme, combination.background);
  const page = tokens.background;
  const foreground = tokens.foreground;
  const label = `${combination.theme}/${combination.background}`;
  return [
    { name: `${label} page`, background: page, foreground },
    { name: `${label} card`, background: tokens.card, foreground },
    { name: `${label} muted`, background: tokens.muted, foreground },
    {
      name: `${label} selected chip`,
      background: blend(tokens.muted, page, 0.4),
      foreground,
    },
  ];
}

function themeFor(background: ReaderBg): Theme {
  applyReaderTheme(background);
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function assertTokenAt(
  tokens: Tokens,
  surface: Surface,
  name: string,
  minimum: number
): void {
  const value = tokens[name];
  expect(value, `token --${name} is not a hex color in styles.css`).toMatch(
    /^#[0-9a-f]{6}$/i
  );
  const ratio = contrastRatio(value, surface.background);
  expect(
    ratio,
    `--${name} ${value} on ${surface.name} ${surface.background} = ${ratio.toFixed(2)}:1, needs ${minimum}:1`
  ).toBeGreaterThanOrEqual(minimum);
}

function topicMixPercent(className: string): number {
  const match = new RegExp(
    `\\.${className} \\{[^}]*color-mix\\(in srgb, var\\(--tc-\\w+\\) (\\d+)%`
  ).exec(css);
  expect(
    match,
    `.${className} no longer mixes --tc-* with a token`
  ).not.toBeNull();
  return Number(match?.[1]);
}

function code(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const TOPIC_LABEL_PERCENT = topicMixPercent("topic-colored");
const TOPIC_COUNT_PERCENT = topicMixPercent("topic-muted");

describe("newspaper theme (plans/034)", () => {
  it("keeps every text step at AA on its surfaces in both modes", () => {
    for (const [mode, tokens] of [
      ["light", paperLight],
      ["dark", paperDark],
    ] as const) {
      for (const surface of [tokens.background, tokens.card, tokens.muted]) {
        for (const step of [
          "foreground",
          "muted-foreground",
          "quiet-foreground",
        ]) {
          const value = tokens[step];
          expect(value, `${mode} --${step} is not a hex color`).toMatch(
            /^#[0-9a-f]{6}$/i
          );
          const ratio = contrastRatio(value, surface);
          expect(
            ratio,
            `${mode} --${step} ${value} on ${surface} = ${ratio.toFixed(2)}:1`
          ).toBeGreaterThanOrEqual(AA_TEXT);
        }
      }
    }
  });

  it("keeps the accent link and ring legible on the page", () => {
    for (const [mode, tokens] of [
      ["light", paperLight],
      ["dark", paperDark],
    ] as const) {
      expect(
        contrastRatio(tokens.accent, tokens.background),
        `${mode} accent`
      ).toBeGreaterThanOrEqual(AA_TEXT);
      expect(
        contrastRatio(tokens.ring, tokens.background),
        `${mode} ring`
      ).toBeGreaterThanOrEqual(AA_LARGE_OR_NON_TEXT);
    }
  });
});

describe("muted text tokens", () => {
  it("enumerates every reader background the prefs feature supports", () => {
    expect(readerBackgrounds).toEqual([
      "default",
      "cream",
      "gray",
      "dark",
      "black",
    ]);
    for (const background of readerBackgrounds) {
      const painted = COMBINATIONS.filter(
        (combination) => combination.background === background
      );
      expect(painted.length, `${background} is never checked`).toBeGreaterThan(
        0
      );
      expect(
        painted.some(
          (combination) => combination.theme === themeFor(background)
        ),
        `${background} is not checked in the theme it is applied in`
      ).toBe(true);
    }
  });

  it("declares the quiet step for every theme the app paints", () => {
    for (const theme of ["light", "dark"] as const) {
      const tokens = theme === "light" ? lightTokens : darkTokens;
      expect(tokens["quiet-foreground"], `${theme} --quiet-foreground`).toMatch(
        /^#[0-9a-f]{6}$/i
      );
      expect(
        tokens["primary-foreground-quiet"],
        `${theme} --primary-foreground-quiet`
      ).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(css).toContain("--color-quiet-foreground: var(--quiet-foreground)");
    expect(css).toContain(
      "--color-primary-foreground-quiet: var(--primary-foreground-quiet)"
    );
  });

  it("keeps every text step at AA on every reader background in both themes", () => {
    for (const combination of COMBINATIONS) {
      const tokens = themeTokens(combination.theme, combination.background);
      for (const surface of surfacesFor(combination)) {
        for (const step of [
          "foreground",
          "muted-foreground",
          "quiet-foreground",
        ]) {
          assertTokenAt(tokens, surface, step, AA_TEXT);
        }
      }
    }
  });

  it("keeps the quiet step on the inverted primary pill at AA", () => {
    for (const theme of ["light", "dark"] as const) {
      const tokens = theme === "light" ? lightTokens : darkTokens;
      const surface: Surface = {
        name: `${theme} primary pill`,
        background: tokens.primary,
        foreground: tokens["primary-foreground"],
      };
      assertTokenAt(tokens, surface, "primary-foreground-quiet", AA_TEXT);
      assertTokenAt(tokens, surface, "primary-foreground", AA_TEXT);
    }
  });

  it("stays quieter than the step above it (the hierarchy the design needs)", () => {
    for (const combination of COMBINATIONS) {
      const tokens = themeTokens(combination.theme, combination.background);
      const page = surfacesFor(combination)[0];
      expect(
        separation(tokens["quiet-foreground"], page.background)
      ).toBeLessThan(separation(tokens["muted-foreground"], page.background));
      expect(
        separation(tokens["muted-foreground"], page.background)
      ).toBeLessThan(separation(tokens.foreground, page.background));
    }
  });

  it("gives the topic count a hue-tinted token that is AA and quieter than its label", () => {
    for (const combination of COMBINATIONS) {
      const tokens = themeTokens(combination.theme, combination.background);
      for (const surface of surfacesFor(combination)) {
        for (const color of TOPIC_COLOR_PALETTE) {
          const hue = combination.theme === "light" ? color.light : color.dark;
          const label = colorMix(hue, surface.foreground, TOPIC_LABEL_PERCENT);
          const count = colorMix(
            hue,
            tokens["quiet-foreground"],
            TOPIC_COUNT_PERCENT
          );
          const labelRatio = contrastRatio(label, surface.background);
          const countRatio = contrastRatio(count, surface.background);
          expect(
            labelRatio,
            `topic label ${hue} on ${surface.name}`
          ).toBeGreaterThanOrEqual(AA_TEXT);
          expect(
            countRatio,
            `topic count ${count} on ${surface.name} ${surface.background}`
          ).toBeGreaterThanOrEqual(AA_TEXT);
          expect(
            countRatio,
            `topic count ${count} is louder than its label ${label} on ${surface.name}`
          ).toBeLessThanOrEqual(labelRatio);
        }
      }
    }
  });

  it("keeps the run-status hover shades at non-text contrast", () => {
    const strip = readFileSync(
      join(here, "../components/system/RunStatusStrip.tsx"),
      "utf8"
    );
    const hover: Record<Theme, Record<string, string>> = {
      light: { red: "#b91c1c", emerald: "#047857" }, // tailwind -700
      dark: { red: "#f87171", emerald: "#34d399" }, // tailwind -400
    };
    for (const className of [
      "hover:bg-red-700",
      "dark:hover:bg-red-400",
      "hover:bg-emerald-700",
      "dark:hover:bg-emerald-400",
    ]) {
      expect(strip).toContain(className);
    }
    for (const combination of COMBINATIONS) {
      for (const surface of surfacesFor(combination)) {
        for (const [name, value] of Object.entries(hover[combination.theme])) {
          expect(
            contrastRatio(value, surface.background),
            `${name} hover on ${surface.name}`
          ).toBeGreaterThanOrEqual(AA_LARGE_OR_NON_TEXT);
        }
      }
    }
  });
});

function accentBlocks(prefix: string): Record<string, Tokens> {
  const out: Record<string, Tokens> = {};
  const pattern = new RegExp(
    `^${prefix}\\.app-shell\\[data-accent="([a-z]+)"\\] \\{([^}]*)\\}`,
    "gm"
  );
  for (const match of css.matchAll(pattern)) {
    out[match[1]] = parseTokens(match[2]);
  }
  return out;
}

describe("accent choices", () => {
  const lightAccents = accentBlocks("");
  const darkAccents = accentBlocks("\\.dark ");

  it("declares a light and a dark block for every non-default accent", () => {
    const prefsAccents = prefsSource
      .match(/export const ACCENTS = \[([^\]]+)\]/)?.[1]
      .match(/"[a-z]+"/g)
      ?.map((quoted) => quoted.replaceAll('"', ""));
    expect(prefsAccents).toEqual(["yellow", "blue", "green", "rose", "violet"]);
    expect(Object.keys(lightAccents)).toEqual([
      "blue",
      "green",
      "rose",
      "violet",
    ]);
    expect(Object.keys(darkAccents)).toEqual(Object.keys(lightAccents));
  });

  it("keeps accent links at AA and the ring at 3:1 on every surface of their theme", () => {
    for (const combination of COMBINATIONS) {
      const blocks = combination.theme === "light" ? lightAccents : darkAccents;
      for (const [accent, tokens] of Object.entries(blocks)) {
        expect(tokens["editorial-accent"], accent).toBe(tokens.accent);
        for (const surface of surfacesFor(combination)) {
          const named = { ...surface, name: `${accent} on ${surface.name}` };
          assertTokenAt(tokens, named, "accent", AA_TEXT);
          assertTokenAt(tokens, named, "ring", AA_LARGE_OR_NON_TEXT);
        }
      }
    }
  });
});

describe("readers that repaint the page", () => {
  it("pins the light text steps on the light reader backgrounds", () => {
    for (const background of ["cream", "gray"] as const) {
      expect(
        readerOverrides[background]["quiet-foreground"],
        `${background} must pin --quiet-foreground`
      ).toBe(lightTokens["quiet-foreground"]);
      expect(readerOverrides[background]["muted-foreground"]).toBe(
        lightTokens["muted-foreground"]
      );
    }
    expect(readerOverrides.default).toBeUndefined();
    expect(readerOverrides.dark).toBeUndefined();
    expect(readerOverrides.black?.background).toBe("#000000");
    expect(readerOverrides.black?.foreground).toBeUndefined();
  });

  it("keeps page-level text AA on a light swatch under the dark class", () => {
    for (const background of ["cream", "gray"] as const) {
      const tokens = themeTokens("dark", background);
      for (const step of [
        "foreground",
        "muted-foreground",
        "quiet-foreground",
      ]) {
        assertTokenAt(
          tokens,
          {
            name: `dark/${background} page`,
            background: tokens.background,
            foreground: tokens.foreground,
          },
          step,
          AA_TEXT
        );
      }
    }
  });

  it("only reaches the theme the swatch paints it in", () => {
    expect(readerBackgrounds.map((b) => [b, themeFor(b)])).toEqual([
      ["default", "light"],
      ["cream", "light"],
      ["gray", "light"],
      ["dark", "dark"],
      ["black", "dark"],
    ]);
  });
});

describe("deliberately broken fixtures (proof the assertions bite)", () => {
  it("rejects a quiet token that only passes on the default background", () => {
    const broken = {
      ...themeTokens("light", "gray"),
      "quiet-foreground": "#6f6f6f",
    };
    const defaultPage = surfacesFor({
      theme: "light",
      background: "default",
    })[0];
    expect(
      contrastRatio(broken["quiet-foreground"], defaultPage.background)
    ).toBeGreaterThanOrEqual(AA_TEXT);
    const grayPage = surfacesFor({
      theme: "light",
      background: "gray",
    })[0];
    expect(() =>
      assertTokenAt(broken, grayPage, "quiet-foreground", AA_TEXT)
    ).toThrow(/quiet-foreground #6f6f6f on light\/gray page/);
  });

  it("rejects a topic count faded toward the page like the old opacity did", () => {
    const surface = surfacesFor({
      theme: "light",
      background: "gray",
    })[0];
    const faded = colorMix("#15803d", surface.background, 70);
    expect(contrastRatio(faded, surface.background)).toBeLessThan(AA_TEXT);
    const count = colorMix(
      "#15803d",
      lightTokens["quiet-foreground"],
      TOPIC_COUNT_PERCENT
    );
    expect(contrastRatio(count, surface.background)).toBeGreaterThanOrEqual(
      AA_TEXT
    );
  });

  it("rejects a dark quiet token that only passes on the page, not the muted row", () => {
    const broken = { ...darkTokens, "quiet-foreground": "#7d7d7d" };
    const muted = surfacesFor({
      theme: "dark",
      background: "dark",
    })[2];
    expect(
      contrastRatio(broken["quiet-foreground"], muted.background)
    ).toBeLessThan(AA_TEXT);
    expect(() =>
      assertTokenAt(broken, muted, "quiet-foreground", AA_TEXT)
    ).toThrow(/quiet-foreground/);
  });

  it("rejects a primary pill count that fades further toward the pill", () => {
    const broken: Tokens = {
      ...lightTokens,
      "primary-foreground-quiet": "#6f6f6f",
    };
    const pill: Surface = {
      name: "primary pill",
      background: broken.primary,
      foreground: broken["primary-foreground"],
    };
    expect(
      contrastRatio(broken["primary-foreground-quiet"], pill.background)
    ).toBeLessThan(AA_TEXT);
    expect(() =>
      assertTokenAt(broken, pill, "primary-foreground-quiet", AA_TEXT)
    ).toThrow(/primary-foreground-quiet/);
  });

  it("rejects a reader background that drops the quiet token", () => {
    const { "quiet-foreground": _dropped, ...withoutPin } =
      readerOverrides.gray;
    expect(() =>
      assertTokenAt(
        { ...darkTokens, ...withoutPin },
        { name: "gray page", background: "#dedede", foreground: "#1c1c1a" },
        "quiet-foreground",
        AA_TEXT
      )
    ).toThrow(/quiet-foreground/);
  });
});

describe("text colors no longer composite toward the surface", () => {
  const textColorSources = [
    "TrendingChips.tsx",
    "CategoryNav.tsx",
    "system/RunStatusStrip.tsx",
    "dither-kit/legend.tsx",
    "mail/lib.ts",
  ].map((file) => ({
    file,
    source: readFileSync(join(here, "../components", file), "utf8"),
  }));
  const buttonSource = readFileSync(
    join(here, "../../../../packages/ui/ui/button.tsx"),
    "utf8"
  );
  const sources = [
    ...textColorSources.map((entry) => ({
      file: entry.file,
      source: code(entry.source),
    })),
    { file: "ui/button.tsx", source: code(buttonSource) },
  ];

  it("has no opacity-* utility left in a text-color position", () => {
    for (const { file, source } of sources) {
      const offenders = source
        .split("\n")
        .filter((line) => /opacity-\d+/.test(line))
        .filter(
          (line) => !/disabled:opacity-|data-\[disabled\]:opacity-/.test(line)
        );
      expect(offenders, `${file} still dims text with opacity`).toEqual([]);
    }
  });

  it("keeps the state a real token instead of deleting it", () => {
    const [trending, category, , legend] = textColorSources;
    expect(trending.source).toContain("topic-muted");
    expect(category.source).toContain("chip-count");
    expect(css).toMatch(
      /\.chip-count\s*\{[^}]*color:\s*var\(--quiet-foreground\);/
    );
    expect(css).toMatch(
      /\.chip-count\s*\{[^}]*color:\s*var\(--primary-foreground-quiet\);/
    );
    expect(legend.source).toContain("text-quiet-foreground");
    expect(buttonSource).toContain("hover:bg-primary/90");
  });
});
