import { formatViews } from "./format.js";
import { icon } from "./icons.js";

/** Eye plus the quiet count. Full phrase is the accessible name. */
export function viewsNode(count, lang) {
  const formatted = formatViews(count, lang);
  if (!formatted) return null;
  const node = document.createElement("span");
  node.className = "story-views";
  const eye = icon("eye");
  const num = document.createElement("span");
  num.className = "story-views-num";
  num.textContent = formatted.shown;
  node.append(eye, num);
  if (formatted.shown !== formatted.label) {
    num.setAttribute("aria-hidden", "true");
    node.title = formatted.label;
    const full = document.createElement("span");
    full.className = "sr-only";
    full.textContent = formatted.label;
    node.append(full);
  }
  return node;
}
