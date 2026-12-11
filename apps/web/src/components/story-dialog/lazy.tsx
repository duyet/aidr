import { type ComponentProps, Suspense } from "react";
import { lazyPanel } from "../../lib/lazy-panel";
import type { StoryDialog as StoryDialogPanel } from "../StoryDialog";

/** The story dialog mounts only after a click, so its code stays out of the
 * first page load. */
const panel = lazyPanel(() =>
  import("../StoryDialog").then((m) => m.StoryDialog)
);

export const usePreloadStoryDialog = panel.usePreload;

export function StoryDialog(props: ComponentProps<typeof StoryDialogPanel>) {
  return (
    <Suspense fallback={null}>
      <panel.Component {...props} />
    </Suspense>
  );
}
