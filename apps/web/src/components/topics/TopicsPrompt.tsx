import { Button } from "@ui-sdk/react/button";
import { Suspense, useEffect, useState } from "react";
import { lazyPanel } from "../../lib/lazy-panel";
import { loadPrefs, usePrefs } from "../../lib/prefs";
import { Bi } from "../Bi";

const picker = lazyPanel(() =>
  import("./TopicPicker").then((m) => m.TopicPicker)
);

/** The first-visit invitation to pick topics. Fixed over the page, so it
 * moves nothing, and never in server HTML. */
export function TopicsPrompt() {
  const { prefs, setPrefs } = usePrefs();
  // Read from storage: the context still holds defaults when this mounts.
  const [eligible, setEligible] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const stored = loadPrefs();
    setEligible(!stored.topicsPromptDismissed && stored.interests.length === 0);
  }, []);

  const chosen = prefs.interests.length > 0;
  if (!eligible || prefs.topicsPromptDismissed || (chosen && !open)) {
    return null;
  }

  return (
    <section
      aria-labelledby="topics-prompt-title"
      className="fixed inset-x-3 bottom-3 z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xl sm:left-auto sm:w-[360px]"
    >
      <h2 id="topics-prompt-title" className="text-[15px] font-semibold">
        <Bi vi="Bạn quan tâm chủ đề nào?" en="What do you follow?" inline />
      </h2>
      {open && (
        <Suspense fallback={null}>
          <picker.Component />
        </Suspense>
      )}
      <div className="flex gap-2">
        {!open && (
          <Button onClick={() => setOpen(true)} className="btn-soft">
            <Bi vi="Chọn chủ đề" en="Pick topics" inline />
          </Button>
        )}
        <Button
          onClick={() => setPrefs({ topicsPromptDismissed: true })}
          className="btn-soft"
        >
          {open ? (
            <Bi vi="Xong" en="Done" inline />
          ) : (
            <Bi vi="Để sau" en="Not now" inline />
          )}
        </Button>
      </div>
    </section>
  );
}
