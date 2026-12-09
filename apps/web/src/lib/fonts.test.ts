/**
 * Guards for the self-hosted font stack added in issue #229.
 *
 * Four failure modes this file exists to prevent, all of which are silent:
 *
 *  1. Dropping the `vietnamese` unicode-range. The product is bilingual, and
 *     the whole Latin Extended Additional block (U+1EA0-1EF9) is missing from
 *     the `latin` subset. A latin-only stack renders Vietnamese with a
 *     system font and nobody notices in an English screenshot.
 *  2. A preload href that no longer matches the emitted `@font-face` src
 *     (Vite renames the asset on any content change). The browser then
 *     downloads the font twice and the preload is pure waste.
 *  3. A regression of `font-display` back to `swap`, which is what the
 *     measured 0.089 CLS was.
 *  4. Splitting a family back into per-subset faces. `optional` decides per
 *     face, so a late vietnamese file painted đ and ầ in Arial inside words
 *     whose other letters were the webfont.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  fontUnicodeRange,
  rangesOf,
  subsetWebFont,
  WEB_FONTS,
} from "../../scripts/subset-fonts";
import {
  FONT_PRELOAD_DECISION,
  NON_CRITICAL_FONT_SUBSETS,
  SANS_FALLBACK_WIDTH_RATIO,
} from "./fonts";

// The font CSS lives in src/, this test in src/lib/.
const srcDir = fileURLToPath(new URL("../", import.meta.url));
const stylesCss = readFileSync(`${srcDir}styles.css`, "utf8");
// Design tokens live in the shared package now (plans/034 phase 1).
const tokensCss = readFileSync(
  fileURLToPath(new URL("../../../../packages/ui/tokens.css", import.meta.url)),
  "utf8"
);
const fontsCss = readFileSync(`${srcDir}fonts.css`, "utf8");

interface Face {
  family: string;
  display: string;
  weight: string;
  /** The whole `src:` descriptor, including any `local(...)` entries. */
  src: string;
  /** The single `url(...)` target, empty for a local()-only face. */
  url: string;
  unicodeRange: string;
}

function parseFaces(css: string): Face[] {
  const faces: Face[] = [];
  const blocks = css.matchAll(/@font-face\s*\{([^}]*)\}/g);
  for (const [, body] of blocks) {
    const pick = (prop: string) =>
      new RegExp(`${prop}\\s*:\\s*([^;]+);`, "i").exec(body)?.[1]?.trim() ?? "";
    const src = pick("src");
    faces.push({
      family: pick("font-family").replace(/^["']|["']$/g, ""),
      display: pick("font-display"),
      weight: pick("font-weight"),
      src,
      url: /url\(["']?([^"')]+)["']?\)/.exec(src)?.[1] ?? "",
      unicodeRange: pick("unicode-range"),
    });
  }
  return faces;
}

const faces = parseFaces(fontsCss);
/** The faces that actually download a file (the local()-only ones do not). */
const webfaces = faces.filter((f) => f.url);

/** Codepoint ranges a @font-face claims, as inclusive [lo, hi] pairs. */
function ranges(face: Face): [number, number][] {
  return face.unicodeRange
    .split(",")
    .map((part) => part.trim().replace(/^U\+/i, ""))
    .filter(Boolean)
    .map((part) => {
      if (part.includes("-")) {
        const [lo, hi] = part.split("-");
        return [Number.parseInt(lo, 16), Number.parseInt(hi, 16)] as [
          number,
          number,
        ];
      }
      const n = Number.parseInt(part, 16);
      return [n, n] as [number, number];
    });
}

function coveredBy(face: Face, codePoint: number): boolean {
  return ranges(face).some(([lo, hi]) => codePoint >= lo && codePoint <= hi);
}

/**
 * The letters of the Vietnamese alphabet (lower case plus Đ), with the five
 * tone marks and the unmarked form on each of the 12 vowels: 90 characters.
 * Built programmatically so a typo cannot quietly shrink the set.
 */
const VI_BASE_LETTERS = [
  "a",
  "ă",
  "â",
  "b",
  "c",
  "d",
  "đ",
  "e",
  "ê",
  "g",
  "h",
  "i",
  "k",
  "l",
  "m",
  "n",
  "o",
  "ô",
  "ơ",
  "p",
  "q",
  "r",
  "s",
  "t",
  "u",
  "ư",
  "v",
  "x",
  "y",
  "Đ",
] as const;

const TONE_MARKS = [
  "",
  "\u0300", // grave
  "\u0301", // acute
  "\u0303", // tilde
  "\u0309", // hook above
  "\u0323", // dot below
] as const;

/** Tone marks only ever sit on vowels in Vietnamese. */
const VI_VOWELS = new Set([
  "a",
  "ă",
  "â",
  "e",
  "ê",
  "i",
  "o",
  "ô",
  "ơ",
  "u",
  "ư",
  "y",
]);

/** Every Vietnamese letter this site can render, as a flat string. */
function vietnameseAlphabet(): string {
  const out: string[] = [];
  for (const base of VI_BASE_LETTERS) {
    // A consonant with a tone mark (ḅ, ḍ, ṭ ...) is not Vietnamese. It was
    // only "covered" before because Fontsource's latin-ext claimed the whole
    // Latin Extended Additional block, which the build-time subset drops.
    for (const tone of VI_VOWELS.has(base) ? TONE_MARKS : [""]) {
      out.push((base + tone).normalize("NFC"));
    }
  }
  return out.join("");
}

describe("self-hosted font stack (#229)", () => {
  it("styles.css does not @import a Fontsource stylesheet", () => {
    // Vite inlines @import at build time, so an @import is not an extra
    // request — but it does mean the browser cannot learn about the woff2
    // files until the render-blocking sheet is parsed. Issue #229 measured
    // that as fonts starting at 1.9 s instead of at HTML-parse time.
    const fontImports = stylesCss
      .split("\n")
      .filter((line) => /@import[^;]*fontsource/i.test(line));
    expect(fontImports).toEqual([]);
  });

  it("styles.css imports the local fonts.css", () => {
    expect(stylesCss).toMatch(/@import\s+"\.\/fonts\.css";/);
  });

  it("declares font-display: optional on every webfont face", () => {
    // `swap` is the measured 0.089 CLS. `block` extends the invisible-text
    // window. `optional` never swaps, so a late font cannot reflow the page.
    // The Newspaper theme faces are the one exception: they are on-demand
    // (only [data-skin="newspaper"] uses them) and the reader chose the
    // theme, so they ship `swap` on purpose (plans/034).
    expect(webfaces.length).toBeGreaterThan(0);
    for (const face of webfaces.filter(
      (f) => f.family !== "Playfair Display"
    )) {
      expect(`${face.family} ${face.url}`).toMatch(/./);
      expect(face.display, face.url).toBe("optional");
    }
  });

  it("covers the whole Vietnamese alphabet in the body font", () => {
    const sans = webfaces.filter((f) => f.family.includes("Inter"));
    const missing = [
      ...new Set([...vietnameseAlphabet()].filter((ch) => ch.trim() === "")),
    ];
    expect(missing).toEqual([]);

    const uncovered = [...new Set([...vietnameseAlphabet()])].filter(
      (ch) => !sans.some((face) => coveredBy(face, ch.codePointAt(0) ?? 0))
    );
    expect(
      uncovered,
      `these Vietnamese characters are not in the Inter face: ${uncovered
        .map(
          (c) => `${c} U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase()}`
        )
        .join(" ")}`
    ).toEqual([]);
  });

  it("covers the whole Vietnamese alphabet in the reader serif", () => {
    // The "Có chân" pref swaps story bodies to this face. A missing subset
    // would render tone marks in Georgia mid-word, which is the "looks
    // broken" bug a Vietnamese reader sees first.
    const serif = webfaces.filter((f) => f.family === "Newsreader Variable");
    expect(serif.length).toBe(1);
    const uncovered = [...new Set([...vietnameseAlphabet()])].filter(
      (ch) =>
        ch.trim() !== "" &&
        !serif.some((face) => coveredBy(face, ch.codePointAt(0) ?? 0))
    );
    expect(uncovered).toEqual([]);
  });

  it("keeps the reader serif off the first-paint stacks", () => {
    // 64 KB is affordable only because the default page never asks for it:
    // the family must be reachable solely through the serif reader pref.
    const stack = (name: string) =>
      new RegExp(`${name}:([^;]*);`).exec(tokensCss)?.[1] ?? "";
    for (const name of ["--content-font-sans", "--editorial-font-heading"]) {
      expect(stack(name)).not.toContain("Newsreader");
    }
    expect(stack("--reader-font-serif")).toMatch(
      /^\s*"Newsreader Variable",[^;]*"Newsreader Fallback"/
    );
    expect(stylesCss).toMatch(
      /\[data-reader-font="serif"\][^{]*\{[^}]*var\(--reader-font-serif\)/
    );
  });

  it("covers the latin-ext macrons that appear in the live feed", () => {
    // Story titles carry polynesian loanwords ("Māori", "Ōtaki"). The trace
    // of the live homepage showed U+0101 and U+014D on both /?lang=en and
    // /?lang=vi, and neither is in the latin or vietnamese subsets — so the
    // latin-ext range is load-bearing and must not be dropped as "unused".
    const loanwords = ["ā", "ē", "ī", "ō", "ū", "Ā", "Ē", "Ī", "Ō", "Ū"];
    const sans = webfaces.filter((f) => f.family.includes("Inter"));
    const uncovered = loanwords.filter(
      (ch) => !sans.some((face) => coveredBy(face, ch.codePointAt(0) ?? 0))
    );
    expect(uncovered).toEqual([]);
  });

  it("declares a metric-matched fallback face for each webfont family", () => {
    for (const family of ["Inter Variable", "Newsreader Variable"]) {
      const fallback = faces.find(
        (f) => f.family === `${family.split(" Variable")[0]} Fallback`
      );
      expect(fallback, `no fallback face for ${family}`).toBeDefined();
      // local() only: the fallback must cost zero network bytes.
      expect(fallback?.src).toMatch(/local\(/);
      expect(fallback?.url).toBe("");
    }
  });

  function fallbackBlock(family: string): string {
    const block = new RegExp(
      `@font-face\\s*\\{[^}]*font-family:\\s*["']?${family}["']?;[^}]*\\}`,
      "s"
    ).exec(fontsCss)?.[0];
    if (!block) throw new Error(`no @font-face block for ${family}`);
    return block;
  }

  function percent(block: string, descriptor: string): number {
    const value = new RegExp(`${descriptor}:\\s*([\\d.]+)%;`).exec(block)?.[1];
    if (value === undefined) throw new Error(`no ${descriptor} in ${block}`);
    return Number(value);
  }

  it("gives the fallback faces the webfont's own vertical metrics", () => {
    // Read by scripts/font-metrics.py out of the shipped woff2/ttf files:
    //   Inter 4.001    unitsPerEm=2048 ascent=1984 descent=494  lineGap=0
    //   Newsreader unitsPerEm=2000 ascent=1470 descent=530  lineGap=0
    // size-adjust scales the overrides as well, so the line box is the
    // product. An override left unscaled after a size-adjust change makes
    // every fallback row shorter than the webfont row.
    const expected: Record<string, [number, number]> = {
      "Inter Fallback": [(1984 / 2048) * 100, (494 / 2048) * 100],
      "Newsreader Fallback": [73.5, 26.5],
    };
    for (const [family, [ascent, descent]] of Object.entries(expected)) {
      const block = fallbackBlock(family);
      const scale = percent(block, "size-adjust") / 100;
      expect(percent(block, "ascent-override") * scale, family).toBeCloseTo(
        ascent,
        1
      );
      expect(percent(block, "descent-override") * scale, family).toBeCloseTo(
        descent,
        1
      );
      expect(block).toMatch(/line-gap-override:\s*0%;/);
    }
  });

  it("scales the sans fallback to Inter's measured width", () => {
    // At 100% Arial set feed rows 6-8% narrower than Inter, so a first visit
    // wrapped rows later and looked a size smaller than every later one.
    const scale = percent(fallbackBlock("Inter Fallback"), "size-adjust") / 100;
    expect(scale).toBeGreaterThanOrEqual(SANS_FALLBACK_WIDTH_RATIO.min);
    expect(scale).toBeLessThanOrEqual(SANS_FALLBACK_WIDTH_RATIO.max);
  });

  it("puts the metric-matched fallback in each font stack", () => {
    // Declaring the face is not enough: it has to be reachable from the
    // family that renders the LCP row, or the overrides never apply.
    expect(tokensCss).toMatch(/--content-font-sans:[^;]*"Inter Fallback"/);
    expect(tokensCss).toMatch(
      /--editorial-font-heading:[^;]*"Inter Fallback"/
    );
  });

  it("sets headings in the first-paint face, not a second family", () => {
    // Headings use `font-heading`, `font-serif` (the older name for the same
    // role) and `.typeset-page` headings. Pointing any of them at another
    // family adds a second font download to every page with a heading,
    // which is what EB Garamond cost before Inter (55 KB).
    for (const token of ["--font-heading", "--font-serif"]) {
      expect(stylesCss).toMatch(
        new RegExp(`${token}: var\\(--editorial-font-heading\\);`)
      );
    }
    expect(stylesCss).toMatch(
      /\.typeset-page \{[^}]*--typeset-font-heading: var\(--editorial-font-heading\)/
    );
    expect(tokensCss).toMatch(/--editorial-font-heading:\s*"Inter Variable"/);
  });

  it("serves each webfont family from exactly one face", () => {
    // font-display: optional picks per face. With latin and vietnamese as
    // two faces, a reader whose cache held only latin saw "đầu" with d and u
    // in the webfont and đ, ầ in Arial. One face makes it all or nothing.
    // Playfair Display (Newspaper theme) is exempt: it ships `swap`, where a
    // per-character subset pick is the normal behavior (plans/034).
    const perFamily = new Map<string, number>();
    for (const face of webfaces.filter(
      (f) => f.family !== "Playfair Display"
    )) {
      perFamily.set(face.family, (perFamily.get(face.family) ?? 0) + 1);
    }
    expect(Object.fromEntries(perFamily)).toEqual(
      Object.fromEntries(WEB_FONTS.map((font) => [font.family, 1]))
    );
  });

  it("does not preload the fonts", () => {
    // Measured, not assumed. Under `font-display: optional` a face is only
    // used if it arrives inside a ~100 ms block period, which 28 KB cannot
    // do on a 1.6 Mbps link. The preload competes with the render-blocking
    // stylesheet and its bytes are then thrown away: 1,016 ms of LCP element
    // render delay without it, 1,332 ms with it, median of 3, cold.
    // If a preload is ever added back, this test is where the decision gets
    // re-litigated with the numbers in hand.
    const root = readFileSync(`${srcDir}routes/__root.tsx`, "utf8");
    const fontPreloads = [...root.matchAll(/rel: "preload"[^}]*}/g)].filter(
      (m) => m[0].includes('as: "font"')
    );
    expect(fontPreloads).toEqual([]);
    expect(FONT_PRELOAD_DECISION).toContain("316 ms");
  });

  it("still declares every non-preloaded subset as a face", () => {
    // They are not on the critical path, but the text still has to render in
    // the right face once they arrive.
    for (const subset of NON_CRITICAL_FONT_SUBSETS) {
      const face = faces.find((f) => f.url.includes(subset));
      expect(face, `no @font-face for ${subset}`).toBeDefined();
    }
  });

  it("keeps the preconnect list at or under Lighthouse's 4-origin advice", () => {
    const root = readFileSync(`${srcDir}routes/__root.tsx`, "utf8");
    const preconnects = [...root.matchAll(/rel: "preconnect"/g)];
    expect(preconnects.length).toBeGreaterThan(0);
    expect(preconnects.length).toBeLessThanOrEqual(4);
    expect(root).toContain('href: "https://j.duyet.net"');
    expect(root).not.toContain("clarity.ms");
  });
});

/** Code points in a TrueType font's cmap (formats 4 and 12). */
function cmapCodePoints(sfnt: Buffer): Set<number> {
  const tables = sfnt.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tables; i++) {
    const rec = 12 + i * 16;
    if (sfnt.toString("latin1", rec, rec + 4) === "cmap") {
      cmap = sfnt.readUInt32BE(rec + 8);
    }
  }
  if (cmap < 0) throw new Error("no cmap table");
  const out = new Set<number>();
  for (let i = 0; i < sfnt.readUInt16BE(cmap + 2); i++) {
    const sub = cmap + sfnt.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = sfnt.readUInt16BE(sub);
    if (format === 4) {
      const segs = sfnt.readUInt16BE(sub + 6) / 2;
      const ends = sub + 14;
      const starts = ends + segs * 2 + 2;
      const deltas = starts + segs * 2;
      const offsets = deltas + segs * 2;
      for (let s = 0; s < segs; s++) {
        const end = sfnt.readUInt16BE(ends + s * 2);
        const start = sfnt.readUInt16BE(starts + s * 2);
        const delta = sfnt.readUInt16BE(deltas + s * 2);
        const offset = sfnt.readUInt16BE(offsets + s * 2);
        for (let c = start; c <= end && c !== 0xffff; c++) {
          const glyph =
            offset === 0
              ? (c + delta) & 0xffff
              : sfnt.readUInt16BE(offsets + s * 2 + offset + (c - start) * 2);
          if (glyph !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      for (let g = 0; g < sfnt.readUInt32BE(sub + 12); g++) {
        const group = sub + 16 + g * 12;
        const end = sfnt.readUInt32BE(group + 4);
        for (let c = sfnt.readUInt32BE(group); c <= end; c++) out.add(c);
      }
    }
  }
  return out;
}

describe("build-time font subsets", () => {
  /** Characters a story title can contain that must never fall back. */
  const required = [
    ...new Set([
      ...vietnameseAlphabet(),
      ...vietnameseAlphabet().toUpperCase(),
      ..."abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789",
      ...".,:;!?'\"()[]-–—‘’“”…%&@#/$€₫₹←→",
      ..."āēīōūĀĒĪŌŪŁłŚśŠšČčŘřŽžĚěŮůŐőŰű",
    ]),
  ];

  for (const font of WEB_FONTS) {
    const face = webfaces.find((f) => f.family === font.family);

    it(`points ${font.family} at its generated file`, () => {
      expect(face?.url).toBe(`./fonts/generated/${font.output}`);
    });

    it(`declares exactly the range the subsetter keeps for ${font.family}`, () => {
      // A code point in the CSS range but not in the file renders as
      // .notdef instead of falling back to the next font in the stack.
      expect(face?.unicodeRange.replace(/\s+/g, " ")).toBe(
        fontUnicodeRange(rangesOf(font))
      );
    });

    it(`keeps every letter a title needs in ${font.family}`, async () => {
      // A title character the face does not claim (or claim and lack) can
      // only come from the next stack family, so hold each face to its
      // own declared range.
      const keep = rangesOf(font);
      const requiredHere = required.filter((ch) => {
        const cp = ch.codePointAt(0) ?? 0;
        return keep.some(([lo, hi]) => cp >= lo && cp <= hi);
      });
      const cmap = cmapCodePoints(await subsetWebFont(font, "truetype"));
      const missing = requiredHere.filter(
        (ch) => !cmap.has(ch.codePointAt(0) ?? 0)
      );
      expect(missing).toEqual([]);
    });

    it(`keeps ${font.family} a small variable woff2`, async () => {
      const woff2 = await subsetWebFont(font);
      // "wOF2" signature.
      expect([...woff2.subarray(0, 4)]).toEqual([0x77, 0x4f, 0x46, 0x32]);
      // The full upstream fonts are 170-450 KB. Hinting and stylistic
      // features stay out. Newsreader carries the same latin + Vietnamese
      // + Latin Extended-A coverage as Inter's 54,300 B, plus more glyphs,
      // and measures 82 KB; Inter itself must stay under 70 KB.
      expect(woff2.length).toBeLessThan(
        font.family === "Inter Variable" ? 70_000 : 90_000
      );
      // The wght axis must survive, or every weight renders as one.
      const sfnt = await subsetWebFont(font, "truetype");
      expect(sfnt.includes(Buffer.from("fvar"))).toBe(true);
      expect(sfnt.includes(Buffer.from("gvar"))).toBe(true);
    });
  }
});
