import { Button } from "@ui-sdk/react/button";
import { useLang } from "../../lib/lang-context";
import { withLang } from "../../lib/locale-url";
import { EMPTY_TASTE } from "../../lib/taste";
import { resetTaste, setTaste, useTaste } from "../../lib/taste-store";
import { Bi } from "../Bi";

/** What the reader can take back: hidden stories, and everything learned. */
export function TasteControls() {
  const lang = useLang();
  const taste = useTaste();
  const hidden = taste.hidden.length;
  const nothing = taste === EMPTY_TASTE;

  return (
    <div className="ph-no-capture flex flex-col gap-2">
      <p className="text-[12.5px] text-muted-foreground">
        <Bi
          vi="AI;DR học từ tin bạn mở, ẩn hoặc muốn bớt. Mọi thứ nằm trong trình duyệt này."
          en="AI;DR learns from the stories you open, hide or want less of. It all stays in this browser."
          inline
        />
      </p>
      <div className="flex flex-wrap gap-1.5">
        <a href={`${withLang("/", lang)}#taste`} className="btn-soft">
          <Bi
            vi={
              taste.interviewedDay === null
                ? "Thử gu nhanh"
                : "Làm lại bài thử gu"
            }
            en={
              taste.interviewedDay === null
                ? "Take the taste test"
                : "Redo the taste test"
            }
            inline
          />
        </a>
        {hidden > 0 && (
          <Button
            className="btn-soft"
            onClick={() => setTaste({ ...taste, hidden: [] })}
          >
            <Bi
              vi={`Hiện lại ${hidden} tin đã ẩn`}
              en={hidden === 1 ? "Unhide 1 story" : `Unhide ${hidden} stories`}
              inline
            />
          </Button>
        )}
        <Button className="btn-soft" disabled={nothing} onClick={resetTaste}>
          <Bi
            vi="Xóa những gì AI;DR đã học"
            en="Reset what AI;DR learned"
            inline
          />
        </Button>
      </div>
    </div>
  );
}
