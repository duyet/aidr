import { Button } from "@ui-sdk/react/button";
import { Suspense, useEffect, useState } from "react";
import { useLang } from "../../lib/lang-context";
import { lazyPanel } from "../../lib/lazy-panel";
import { loadPrefs, usePrefs } from "../../lib/prefs";
import { Bi } from "../Bi";

const picker = lazyPanel(() =>
  import("./TopicPicker").then((m) => m.TopicPicker)
);
const tasteTest = lazyPanel(() =>
  import("./TasteTest").then((m) => m.TasteTest)
);

/** Opens the taste test from anywhere on the home page: `/#taste`. */
export const TASTE_TEST_HASH = "#taste";

type Panel = "closed" | "picker" | "test";

/** The first-visit invitation to pick topics or take the taste test. Fixed
 * over the page, so it moves nothing, and never in server HTML. A reader who
 * asks for the test again (`TASTE_TEST_HASH`) gets it whatever they chose
 * before. */
export function TopicsPrompt() {
  const lang = useLang();
  const { prefs, setPrefs } = usePrefs();
  // Read from storage: the context still holds defaults when this mounts.
  const [eligible, setEligible] = useState(false);
  const [asked, setAsked] = useState(false);
  const [panel, setPanel] = useState<Panel>("closed");
  useEffect(() => {
    const stored = loadPrefs();
    setEligible(!stored.topicsPromptDismissed && stored.interests.length === 0);
    const onHash = () => {
      if (window.location.hash !== TASTE_TEST_HASH) return;
      setAsked(true);
      setPanel("test");
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const chosen = prefs.interests.length > 0;
  const firstVisit =
    eligible && !prefs.topicsPromptDismissed && (!chosen || panel !== "closed");
  if (!firstVisit && !asked) return null;

  function close() {
    if (window.location.hash === TASTE_TEST_HASH) {
      history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    }
    setAsked(false);
    setPanel("closed");
    setPrefs({ topicsPromptDismissed: true });
  }

  return (
    <section
      aria-labelledby="topics-prompt-title"
      className="fixed inset-x-3 bottom-3 z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xl sm:left-auto sm:w-[360px]"
    >
      <h2 id="topics-prompt-title" className="text-[15px] font-semibold">
        {panel === "test" ? (
          <Bi vi="Thử gu nhanh" en="Quick taste test" inline />
        ) : (
          <Bi vi="Bạn quan tâm chủ đề nào?" en="What do you follow?" inline />
        )}
      </h2>
      {panel !== "closed" && (
        <Suspense fallback={null}>
          {panel === "test" ? (
            <tasteTest.Component
              lang={lang}
              onDone={() => {
                setAsked(true);
                setPanel("picker");
              }}
            />
          ) : (
            <picker.Component />
          )}
        </Suspense>
      )}
      <div className="flex flex-wrap gap-2">
        {panel === "closed" && (
          <>
            <Button onClick={() => setPanel("test")} className="btn-soft">
              <Bi vi="Thử gu nhanh" en="Take the taste test" inline />
            </Button>
            <Button onClick={() => setPanel("picker")} className="btn-soft">
              <Bi vi="Chọn chủ đề" en="Pick topics" inline />
            </Button>
          </>
        )}
        {panel === "test" && (
          <Button onClick={() => setPanel("picker")} className="btn-soft">
            <Bi vi="Chọn chủ đề" en="Pick topics" inline />
          </Button>
        )}
        <Button onClick={close} className="btn-soft">
          {panel === "picker" ? (
            <Bi vi="Xong" en="Done" inline />
          ) : (
            <Bi vi="Để sau" en="Not now" inline />
          )}
        </Button>
      </div>
    </section>
  );
}
