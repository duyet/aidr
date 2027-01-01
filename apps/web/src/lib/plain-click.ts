import type { MouseEvent } from "react";

/** A click the page may handle itself. Any other opens the link as usual. */
export function plainClick(e: MouseEvent): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
