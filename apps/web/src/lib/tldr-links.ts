import type { TldrCount } from "./prefs";
import { storyPath } from "./slug";
import type { Lang, TldrBullet } from "./types";

export function tldrCountOptions(
  bulletCount: number
): { effective: number; nominal: TldrCount }[] {
  const options: { effective: number; nominal: TldrCount }[] = [];
  if (bulletCount > 8) {
    options.push({ effective: 8, nominal: 8 });
    const cap12 = Math.min(bulletCount, 12);
    options.push({ effective: cap12, nominal: 12 });
    if (bulletCount > 12) {
      const cap16 = Math.min(bulletCount, 16);
      if (cap16 !== cap12) options.push({ effective: cap16, nominal: 16 });
    }
  }
  return options;
}

export function tldrShownCount(bulletCount: number, count: TldrCount): number {
  const options = tldrCountOptions(bulletCount);
  const selectedOption =
    options.find((option) => option.nominal === count) ??
    options[options.length - 1];
  return selectedOption ? selectedOption.effective : bulletCount;
}

export function tldrAnchorStoryPaths(
  bullets: TldrBullet[],
  lang: Lang
): string[] {
  const paths: string[] = [];
  for (const bullet of bullets) {
    const primaryId = bullet.item_ids?.[0];
    if (!primaryId) continue;
    paths.push(storyPath({ id: primaryId }, lang));
  }
  return paths;
}
