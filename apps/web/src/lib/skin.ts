import { DEFAULT_THEME, THEME_STORAGE_KEY } from "@aidr/ui/themes";

/**
 * Runs in <head> right after the URL privacy boot script (ssr-head.ts),
 * before any stylesheet paints: sets `html[data-skin]` from the bare
 * localStorage key. AI;DR is the absence of the attribute, so the default
 * writes nothing. Tiny on purpose, no JSON parse, and it never throws when
 * storage is blocked (private mode).
 */
export const SKIN_BOOT_SCRIPT = `try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s&&s!=="${DEFAULT_THEME}")document.documentElement.dataset.skin=s}catch(e){}`;
