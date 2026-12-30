import type { Lang } from "./types";

export interface NotFoundCopy {
  heading: string;
  body: string;
  home: string;
  documentTitle: string;
  suggestions: string;
  didYouMean: string;
}

export function notFoundCopy(lang: Lang): NotFoundCopy {
  if (lang === "vi") {
    return {
      heading: "404",
      body: "Không tìm thấy trang.",
      home: "Về trang chính",
      documentTitle: "Không tìm thấy trang | AI;DR",
      suggestions: "Có thể bạn đang tìm",
      didYouMean: "Có phải bạn muốn vào",
    };
  }
  return {
    heading: "404",
    body: "Page not found.",
    home: "Go home",
    documentTitle: "Page not found | AI;DR",
    suggestions: "You might be looking for",
    didYouMean: "Did you mean",
  };
}
