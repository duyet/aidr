/**
 * Run a callback once a person acts on the page: a tap, a key, or a wheel or
 * touch scroll. Loading a page is not enough, because crawlers and link
 * previews do that too. Scripted events and automated browsers never count.
 * A plain `scroll` event is left out: the browser fires it by itself when it
 * restores a position.
 */
const ACTIONS = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

export function onHumanAction(cb: () => void): () => void {
  if (typeof window === "undefined" || navigator.webdriver) return () => {};
  const stop = () => {
    for (const name of ACTIONS) window.removeEventListener(name, act, true);
  };
  const act = (event: Event) => {
    if (!event.isTrusted) return;
    stop();
    cb();
  };
  for (const name of ACTIONS) {
    window.addEventListener(name, act, { capture: true, passive: true });
  }
  return stop;
}
