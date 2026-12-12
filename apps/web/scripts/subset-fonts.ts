import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import subsetFont from "subset-font";

type Range = readonly [number, number];

const LATIN: readonly Range[] = [
  [0x0000, 0x00ff],
  [0x0131, 0x0131],
  [0x0152, 0x0153],
  [0x02bb, 0x02bc],
  [0x02c6, 0x02c6],
  [0x02da, 0x02da],
  [0x02dc, 0x02dc],
  [0x0304, 0x0304],
  [0x0308, 0x0308],
  [0x0329, 0x0329],
  [0x2000, 0x206f],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
  [0x2191, 0x2191],
  [0x2193, 0x2193],
  [0x2212, 0x2212],
  [0x2215, 0x2215],
  [0xfeff, 0xfeff],
  [0xfffd, 0xfffd],
];

const VIETNAMESE: readonly Range[] = [
  [0x0102, 0x0103],
  [0x0110, 0x0111],
  [0x0128, 0x0129],
  [0x0168, 0x0169],
  [0x01a0, 0x01a1],
  [0x01af, 0x01b0],
  [0x0300, 0x0301],
  [0x0303, 0x0304],
  [0x0308, 0x0309],
  [0x0323, 0x0323],
  [0x0329, 0x0329],
  [0x1ea0, 0x1ef9],
  [0x20ab, 0x20ab],
];

const LATIN_EXT: readonly Range[] = [
  [0x0100, 0x017f],
  [0x20b9, 0x20b9],
];

const ARROWS: readonly Range[] = [[0x2190, 0x2193]];

export const FONT_RANGES: readonly Range[] = (() => {
  const sorted = [...LATIN, ...VIETNAMESE, ...LATIN_EXT, ...ARROWS].toSorted(
    (a, b) => a[0] - b[0]
  );
  const out: [number, number][] = [];
  for (const [lo, hi] of sorted) {
    const last = out.at(-1);
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
})();

const hex = (n: number) => n.toString(16).toUpperCase().padStart(4, "0");

export const SERIF_FONT_RANGES: readonly Range[] = FONT_RANGES.filter(
  ([lo]) => lo !== 0x2190
);

export function rangesOf(font: WebFont): readonly Range[] {
  return font.ranges ?? FONT_RANGES;
}

export function fontUnicodeRange(
  ranges: readonly Range[] = FONT_RANGES
): string {
  return ranges
    .map(([lo, hi]) => (lo === hi ? `U+${hex(lo)}` : `U+${hex(lo)}-${hex(hi)}`))
    .join(", ");
}

const LAYOUT_FEATURES = [
  "ccmp",
  "dnom",
  "frac",
  "kern",
  "liga",
  "locl",
  "mark",
  "mkmk",
  "numr",
  "pnum",
  "rlig",
  "tnum",
];

const appRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const fontsDir = join(appRoot, "src", "fonts");

export interface WebFont {
  family: string;
  source: string;
  output: string;
  pin?: Record<string, number>;
  ranges?: readonly Range[];
}

export const WEB_FONTS: readonly WebFont[] = [
  {
    family: "Inter Variable",
    source: "inter-opsz-wght.woff2",
    output: "inter-wght-normal.woff2",
    pin: { opsz: 14 },
  },
  {
    family: "Newsreader Variable",
    source: "newsreader-opsz-wght.woff2",
    output: "newsreader-wght-normal.woff2",
    pin: { opsz: 14 },
    ranges: SERIF_FONT_RANGES,
  },
];

export const sourcePath = (font: WebFont) =>
  join(fontsDir, "source", font.source);
export const outputPath = (font: WebFont) =>
  join(fontsDir, "generated", font.output);

export function fontText(ranges: readonly Range[] = FONT_RANGES): string {
  let text = "";
  for (const [lo, hi] of ranges) {
    for (let c = lo; c <= hi; c++) text += String.fromCodePoint(c);
  }
  return text;
}

export function subsetWebFont(
  font: WebFont,
  targetFormat: "woff2" | "truetype" = "woff2"
): Promise<Buffer> {
  return subsetFont(readFileSync(sourcePath(font)), fontText(rangesOf(font)), {
    targetFormat,
    noHinting: true,
    keepFeatures: LAYOUT_FEATURES,
    ...(font.pin ? { variationAxes: font.pin } : {}),
  });
}

export async function writeSubsetFonts(): Promise<void> {
  for (const font of WEB_FONTS) {
    const out = await subsetWebFont(font);
    const path = outputPath(font);
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, out);
    renameSync(tmp, path);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeSubsetFonts();
  for (const font of WEB_FONTS) {
    const bytes = readFileSync(outputPath(font)).length;
    console.log(`${outputPath(font)} ${bytes.toLocaleString()} B`);
  }
}
