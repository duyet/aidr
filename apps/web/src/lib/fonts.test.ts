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

const srcDir = fileURLToPath(new URL("../", import.meta.url));
const stylesCss = readFileSync(`${srcDir}styles.css`, "utf8");
const tokensCss = readFileSync(
  fileURLToPath(new URL("../../../../packages/ui/tokens.css", import.meta.url)),
  "utf8"
);
const fontsCss = readFileSync(`${srcDir}fonts.css`, "utf8");

interface Face {
  family: string;
  display: string;
  weight: string;
  src: string;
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
const webfaces = faces.filter((f) => f.url);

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

function vietnameseAlphabet(): string {
  const out: string[] = [];
  for (const base of VI_BASE_LETTERS) {
    for (const tone of VI_VOWELS.has(base) ? TONE_MARKS : [""]) {
      out.push((base + tone).normalize("NFC"));
    }
  }
  return out.join("");
}

describe("self-hosted font stack (#229)", () => {
  it("styles.css does not @import a Fontsource stylesheet", () => {
    const fontImports = stylesCss
      .split("\n")
      .filter((line) => /@import[^;]*fontsource/i.test(line));
    expect(fontImports).toEqual([]);
  });

  it("styles.css imports the local fonts.css", () => {
    expect(stylesCss).toMatch(/@import\s+"\.\/fonts\.css";/);
  });

  it("declares font-display: optional on every webfont face", () => {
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
    const scale = percent(fallbackBlock("Inter Fallback"), "size-adjust") / 100;
    expect(scale).toBeGreaterThanOrEqual(SANS_FALLBACK_WIDTH_RATIO.min);
    expect(scale).toBeLessThanOrEqual(SANS_FALLBACK_WIDTH_RATIO.max);
  });

  it("puts the metric-matched fallback in each font stack", () => {
    expect(tokensCss).toMatch(/--content-font-sans:[^;]*"Inter Fallback"/);
    expect(tokensCss).toMatch(/--editorial-font-heading:[^;]*"Inter Fallback"/);
  });

  it("sets headings in the first-paint face, not a second family", () => {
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
    const root = readFileSync(`${srcDir}routes/__root.tsx`, "utf8");
    const fontPreloads = [...root.matchAll(/rel: "preload"[^}]*}/g)].filter(
      (m) => m[0].includes('as: "font"')
    );
    expect(fontPreloads).toEqual([]);
    expect(FONT_PRELOAD_DECISION).toContain("316 ms");
  });

  it("still declares every non-preloaded subset as a face", () => {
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
      expect(face?.unicodeRange.replace(/\s+/g, " ")).toBe(
        fontUnicodeRange(rangesOf(font))
      );
    });

    it(`keeps every letter a title needs in ${font.family}`, async () => {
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
      expect([...woff2.subarray(0, 4)]).toEqual([0x77, 0x4f, 0x46, 0x32]);
      expect(woff2.length).toBeLessThan(
        font.family === "Inter Variable" ? 70_000 : 90_000
      );
      const sfnt = await subsetWebFont(font, "truetype");
      expect(sfnt.includes(Buffer.from("fvar"))).toBe(true);
      expect(sfnt.includes(Buffer.from("gvar"))).toBe(true);
    });
  }
});
