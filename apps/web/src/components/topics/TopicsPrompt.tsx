import { Button } from "@ui-sdk/react/button";
import { Suspense, useEffect, useState } from "react";
import {
  abGoal,
  abSeen,
  abVariant,
  STORY_OPENED,
  storyOpened,
} from "../../lib/ab";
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

export const TASTE_TEST_HASH = "#taste";

type Panel = "closed" | "picker" | "test";

export function TopicsPrompt() {
  const lang = useLang();
  const { prefs, setPrefs } = usePrefs();
  const [eligible, setEligible] = useState(false);
  const [waiting, setWaiting] = useState(false);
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

  useEffect(() => {
    if (!eligible) return;
    setWaiting(abVariant("topics") === "b" && !storyOpened());
    const show = () => setWaiting(false);
    window.addEventListener(STORY_OPENED, show);
    const stop = abSeen("topics");
    return () => {
      window.removeEventListener(STORY_OPENED, show);
      stop();
    };
  }, [eligible]);

  const chosen = prefs.interests.length > 0;
  useEffect(() => {
    if (eligible && chosen) abGoal("topics");
  }, [eligible, chosen]);
  const firstVisit =
    eligible &&
    !waiting &&
    !prefs.topicsPromptDismissed &&
    (!chosen || panel !== "closed");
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
      className="fixed inset-x-3 bottom-3 max-[699px]:bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 flex max-h-[70dvh] flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-xl sm:left-auto sm:w-[360px]"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="topics-prompt-title" className="text-[15px] font-semibold">
          {panel === "test" ? (
            <Bi vi="Làm bài thử gu" en="Quick taste test" inline />
          ) : (
            <Bi vi="Bạn quan tâm chủ đề nào?" en="What do you follow?" inline />
          )}
        </h2>
        <Button onClick={close} className="btn-link shrink-0">
          {panel === "picker" ? (
            <Bi vi="Xong" en="Done" inline />
          ) : (
            <Bi vi="Để sau" en="Not now" inline />
          )}
        </Button>
      </div>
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
      {panel !== "picker" && (
        <div className="flex flex-wrap gap-2">
          {panel === "closed" && (
            <Button
              onClick={() => setPanel("test")}
              className="btn-soft flex-1"
            >
              <Bi vi="Làm bài thử gu" en="Take the taste test" inline />
            </Button>
          )}
          <Button
            onClick={() => setPanel("picker")}
            className="btn-soft flex-1"
          >
            <Bi vi="Chọn chủ đề" en="Pick topics" inline />
          </Button>
        </div>
      )}
    </section>
  );
}
