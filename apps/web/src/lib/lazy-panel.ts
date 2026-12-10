import { type ComponentType, lazy } from "react";
import { usePreloadAfterPaint } from "./preload-after-paint";

type Loaded<P> = { default: ComponentType<P> };

/**
 * React.lazy for a component that only an interaction mounts: a dialog or a
 * drawer body. Its chunk stays off the first load and is fetched once the
 * page has painted (`usePreload`). Once it has arrived the component renders
 * in the same commit as its parent instead of suspending for a tick, so a
 * panel opened after the preload mounts, paints and takes focus as a static
 * import did. An open before that shows the Suspense fallback until the
 * chunk lands.
 */
export function lazyPanel<P extends object>(
  load: () => Promise<ComponentType<P>>
) {
  let loaded: Loaded<P> | undefined;
  const preload = () =>
    load().then((component) => {
      loaded = { default: component };
      return loaded;
    });
  const Component = lazy(() => {
    const ready = loaded;
    if (!ready) return preload();
    // React.lazy reads a thenable that resolves synchronously in the same
    // render (react lazyInitializer), so a loaded panel never suspends.
    return {
      // biome-ignore lint/suspicious/noThenProperty: a synchronous thenable is the point
      then: (resolve: (m: Loaded<P>) => void) => resolve(ready),
    } as Promise<Loaded<P>>;
  });
  return {
    Component,
    preload,
    usePreload: () => usePreloadAfterPaint(preload),
  };
}
