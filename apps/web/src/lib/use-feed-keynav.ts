import { useEffect, useRef } from "react";

export const FEED_KEYNAV_SELECTOR = "[data-keynav]";

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.matches("input, textarea, select, [contenteditable]")
  );
}

function visibleTargets(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(FEED_KEYNAV_SELECTOR)
  ).filter((el) => el.getClientRects().length > 0 && !el.closest("[hidden]"));
}

export function nextKeyNavTarget(
  targets: HTMLElement[],
  active: Element | null,
  step: 1 | -1,
  viewportHeight: number
): HTMLElement | undefined {
  const current = active
    ? targets.findIndex((el) => el === active || el.contains(active))
    : -1;
  if (current !== -1) return targets[current + step];
  if (step === 1) {
    return (
      targets.find((el) => el.getBoundingClientRect().top >= 0) ?? targets[0]
    );
  }
  return (
    targets.findLast(
      (el) => el.getBoundingClientRect().bottom <= viewportHeight
    ) ?? targets[targets.length - 1]
  );
}

export interface FeedKeyHandlers {
  onHelp?: () => void;
  onEscape?: () => void;
}

export function useFeedKeyNav(handlers: FeedKeyHandlers = {}): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.isComposing || isEditable(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key === "?") {
        if (!ref.current.onHelp) return;
        e.preventDefault();
        ref.current.onHelp();
        return;
      }
      if (e.key === "Escape") {
        ref.current.onEscape?.();
        return;
      }
      if (e.key !== "j" && e.key !== "k") return;
      if (e.shiftKey) return;
      const next = nextKeyNavTarget(
        visibleTargets(),
        document.activeElement,
        e.key === "j" ? 1 : -1,
        window.innerHeight
      );
      if (!next) return;
      e.preventDefault();
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);
}
