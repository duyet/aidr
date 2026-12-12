import { DEFAULT_THEME, THEME_STORAGE_KEY } from "@aidr/ui/themes";

export const SKIN_BOOT_SCRIPT = `try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");if(s&&s!=="${DEFAULT_THEME}")document.documentElement.dataset.skin=s}catch(e){}`;
