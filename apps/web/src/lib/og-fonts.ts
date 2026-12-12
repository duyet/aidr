import { STORY_OG_HEIGHT, STORY_OG_WIDTH } from "./story-og";

export const STORY_OG_FONT_SOURCES = {
  medium: "/fonts/be-vietnam-pro-500.ttf",
  bold: "/fonts/be-vietnam-pro-700.ttf",
} as const;

export const STORY_OG_FONT_FAMILY = "Be Vietnam Pro";

export const VIETNAMESE_ALPHABET =
  "ÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚĂĐĨŨƠƯ" +
  "ẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼ" +
  "ỀỂỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪỬỮỰỲỴỶỸ" +
  "àáâãèéêìíòóôõùúăđĩũơư" +
  "ạảấầẩẫậắằẳẵặẹẻẽềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ";

export interface StoryOgFontAsset {
  name: string;
  data: ArrayBuffer;
  weight: 500 | 700;
  style: "normal";
}

export type StoryOgFontLoader = (
  path: string
) => Promise<ArrayBuffer | null> | ArrayBuffer | null;

export async function loadStoryOgFonts(
  load: StoryOgFontLoader
): Promise<StoryOgFontAsset[]> {
  const weights = [
    [500, STORY_OG_FONT_SOURCES.medium],
    [700, STORY_OG_FONT_SOURCES.bold],
  ] as const;

  const resolved = await Promise.all(
    weights.map(async ([weight, path]) => {
      const data = await load(path);
      return data && data.byteLength > 0
        ? ({
            name: STORY_OG_FONT_FAMILY,
            data,
            weight,
            style: "normal",
          } satisfies StoryOgFontAsset)
        : null;
    })
  );

  return resolved.filter((font): font is StoryOgFontAsset => font !== null);
}

export interface StoryOgRenderOptions {
  width: number;
  height: number;
  fonts?: StoryOgFontAsset[];
}

export function storyOgRenderOptions(
  fonts: StoryOgFontAsset[]
): StoryOgRenderOptions {
  return {
    width: STORY_OG_WIDTH,
    height: STORY_OG_HEIGHT,
    ...(fonts.length ? { fonts } : {}),
  };
}

export type OgAssetEnv = {
  ASSETS?: { fetch: (r: Request) => Promise<Response> };
};

function assetsGet(path: string): Request {
  return new Request(`https://assets.local${path}`, {
    method: "GET",
    headers: { Accept: "*/*" },
  });
}

export async function loadOgFontAsset(
  env: OgAssetEnv | undefined,
  path: string
): Promise<ArrayBuffer | null> {
  try {
    const res = await env?.ASSETS?.fetch(assetsGet(path));
    if (!res?.ok) return null;
    const ctype = (res.headers.get("content-type") ?? "").toLowerCase();
    if (ctype.includes("text/html")) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength > 1000 ? buf : null;
  } catch {
    return null;
  }
}
