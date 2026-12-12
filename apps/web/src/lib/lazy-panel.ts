import { type ComponentType, lazy } from "react";
import { usePreloadAfterPaint } from "./preload-after-paint";

type Loaded<P> = { default: ComponentType<P> };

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
