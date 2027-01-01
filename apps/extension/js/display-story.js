import { uiLang } from "./i18n.js";
import { pickSummary, storyVersions } from "./shared/summary-length.js";

export function isBilingual(settings) {
  return settings.bilingual === true || settings.language === "both";
}

export function primaryLang(settings) {
  if (!isBilingual(settings)) return uiLang(settings);
  return settings.bilingualFirst === "en" ? "en" : "vi";
}

export function secondaryLang(settings) {
  return primaryLang(settings) === "vi" ? "en" : "vi";
}

function looksVietnamese(text) {
  return /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i.test(
    text
  );
}

function ownTitles(story) {
  const viRaw = story.title_vi?.trim() || "";
  const vi = viRaw || (looksVietnamese(story.title) ? story.title : "") || null;
  const en = vi && story.title === vi ? null : story.title || null;
  return { vi, en };
}

export function titleRows(story, settings) {
  const own = ownTitles(story);
  const leading = primaryLang(settings);
  if (!isBilingual(settings)) {
    if (leading === "vi" && !own.vi) {
      return [{ lang: "en", text: own.en || story.title, fallback: true }];
    }
    return [
      {
        lang: leading,
        text: leading === "vi" ? own.vi || story.title : own.en || story.title,
        fallback: false,
      },
    ];
  }
  const other = secondaryLang(settings);
  return [leading, other]
    .map((lang) => ({
      lang,
      text: lang === "vi" ? own.vi : own.en,
      fallback: false,
    }))
    .filter((row) => row.text);
}

export function summaryRows(story, settings) {
  const wanted =
    settings.summaryLength === "very_short" ? "very_short" : "short";
  const own = {
    vi: pickSummary(storyVersions(story, "vi"), wanted)?.text ?? null,
    en: pickSummary(storyVersions(story, "en"), wanted)?.text ?? null,
  };
  const langs = isBilingual(settings)
    ? [primaryLang(settings), secondaryLang(settings)]
    : [primaryLang(settings)];
  return langs
    .map((lang) => ({ lang, text: own[lang] }))
    .filter((row) => row.text);
}

export function displayStory(story, settings) {
  const titles = titleRows(story, settings);
  const summaries = summaryRows(story, settings);
  return {
    raw: story,
    id: story.id,
    url: story.url,
    permalink: story.permalink,
    category: story.category,
    tags: story.tags || [],
    sources: story.sources || [],
    published_at: story.published_at,
    image_url: story.image_url,
    vote_net: story.vote_net,
    rank_score: story.rank_score,
    views: story.views,
    lang: primaryLang(settings),
    title: titles[0] || { lang: "en", text: story.title, fallback: false },
    secondTitle: titles[1] || null,
    summary: summaries[0] || null,
    secondSummary: summaries[1] || null,
    searchText: [story.title, story.title_vi].map((text) =>
      (text ?? "").toLowerCase()
    ),
  };
}
