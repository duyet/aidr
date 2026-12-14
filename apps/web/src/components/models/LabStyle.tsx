import type { LabColor } from "../../lib/lab-colors";

/** Black or white, whichever reads on the fill (WCAG relative luminance). */
export function inkOn(hex: string): "#111111" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#111111" : "#ffffff";
}

/**
 * The colours of the labs a chart shows as `.lab-<key>` classes that set
 * `--lab` (the fill) and `--lab-ink` (text set on that fill): light by
 * default and the dark step under `.dark`, so a mark is
 * `fill="var(--lab)"` and the page's theme picks the value. Lab keys are
 * letters and digits only (`labId`), so they are safe in a selector.
 */
export function LabStyle({ colors }: { colors: Record<string, LabColor> }) {
  const css = Object.entries(colors)
    .filter(([lab]) => /^[a-z0-9]+$/.test(lab))
    .map(
      ([lab, c]) =>
        `.lab-${lab}{--lab:${c.light};--lab-ink:${inkOn(c.light)}}.dark .lab-${lab}{--lab:${c.dark};--lab-ink:${inkOn(c.dark)}}`
    )
    .join("");
  // biome-ignore lint/security/noDangerouslySetInnerHtml: built from hex colours in our own table and selector-safe lab keys.
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
