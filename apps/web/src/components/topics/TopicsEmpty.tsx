import { usePrefs } from "../../lib/prefs";
import { Bi } from "../Bi";

/** "Only my topics" left nothing to show: say so and offer the way out. */
export function TopicsEmpty() {
  const { setPrefs } = usePrefs();
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center text-muted-foreground">
      <p>
        <Bi
          vi="Chưa có tin nào thuộc chủ đề của bạn."
          en="No stories match your topics."
          inline
        />
      </p>
      <button
        type="button"
        onClick={() => setPrefs({ onlyMyTopics: false })}
        className="btn-link"
      >
        <Bi vi="Xem tất cả tin" en="Show all stories" inline />
      </button>
    </div>
  );
}
