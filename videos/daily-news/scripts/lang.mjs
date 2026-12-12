export const LANGS = ["en", "vi", "visub"];

export function cutOf(argv) {
  const i = argv.indexOf("--lang");
  return cutFor(i > 0 ? argv[i + 1] : "en");
}

export function cutFor(lang) {
  if (!LANGS.includes(lang))
    throw new Error(`--lang ${lang}: ${LANGS.join(" | ")}`);
  if (lang === "visub") return subsCut();
  const dot = lang === "en" ? "" : `.${lang}`;
  const dash = lang === "en" ? "" : `-${lang}`;
  return {
    lang,
    screen: lang,
    subs: null,
    page: lang,
    audio: lang,
    formats: null,
    args: lang === "en" ? [] : ["--lang", lang],
    script: `script${dot}.json`,
    voice: `voice${dash}`,
    out: `out${dash}`,
    captions: `captions${dot}.srt`,
    timeline: `timeline${dot}.json`,
    snap: (fmt) => `snap${dash}-${fmt}`,
    video: (date, fmt) =>
      isWeekly(date)
        ? `aidr-weekly-${date.slice(5)}${dash}-${fmt}-4k.mp4`
        : `aidr-daily-${date}${dash}-${fmt}-4k.mp4`,
    cover: (date, fmt) =>
      isWeekly(date)
        ? `cover-weekly-${date.slice(5)}${dash}-${fmt}.png`
        : `cover-${date}${dash}-${fmt}.png`,
  };
}

function subsCut() {
  const en = cutFor("en");
  return {
    ...en,
    lang: "visub",
    screen: "vi",
    subs: {
      lang: "vi",
      json: "captions.visub.json",
      srt: "captions.visub.srt",
      youtube: "youtube.visub.json",
      screen: "screen.visub.json",
    },
    page: "vi",
    audio: "en",
    formats: ["16x9"],
    resolution: { "16x9": "landscape" },
    args: ["--lang", "visub"],
    out: "out-visub",
    captions: "captions.visub.srt",
    snap: (fmt) => `snap-visub-${fmt}`,
    video: (date, fmt) => `aidr-daily-${date}-visub-${fmt}-1080p.mp4`,
    cover: (date, fmt) => `cover-${date}-visub-${fmt}.png`,
  };
}

export const formatsOf = (cut, config, env = process.env) => {
  const all = cut.formats ?? Object.keys(config.formats);
  const only = env.AIDR_FORMATS?.split(",").filter(Boolean);
  return only ? all.filter((fmt) => only.includes(fmt)) : all;
};

export const isWeekly = (date) => /^week-\d{4}-W\d{2}$/.test(date);
