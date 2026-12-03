import { uiLang } from "./i18n.js";

/** Bilingual is either the dedicated pref or the legacy "both" language. */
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

/** Title rows for a story, from each language's own column. In single-language
 *  VI the labelled English fallback is kept (the EN badge in the row). */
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
  const own = {
    vi: story.summary_vi?.trim() || null,
    en: story.summary?.trim() || null,
  };
  const langs = isBilingual(settings)
    ? [primaryLang(settings), secondaryLang(settings)]
    : [primaryLang(settings)];
  return langs
    .map((lang) => ({ lang, text: own[lang] }))
    .filter((row) => row.text);
}
