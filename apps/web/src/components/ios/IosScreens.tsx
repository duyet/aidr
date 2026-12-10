import type { CSSProperties } from "react";
import type { Lang } from "../../lib/types";

/** A numbered note on a screenshot. `top` and `left` are percentages of the
 *  600 x 1304 capture and point at chrome that sits at the same place in the
 *  English and Vietnamese captures. */
interface Callout {
  top: number;
  left: number;
  en: string;
  vi: string;
}

interface Shot {
  key: string;
  en: string;
  vi: string;
  callouts: Callout[];
}

/**
 * In-app screens from the live-edition App Store capture of 0.1.28 (real
 * story pictures), one set per language, resized to 600 x 1304. Read from
 * `public/media/ios/<key>-<lang>.webp`: today = 02-today, brief = 01-feed,
 * story = 03-story, share = 04-share, customize = 07-customize, calendar =
 * 06-calendar in the ios-screenshots artifact. Refresh them from the next
 * capture the same way, and move a callout when its control moves.
 *
 * Every note names something the shipped app does and the capture shows.
 */
export const SHOTS: Shot[] = [
  {
    key: "today",
    en: "Today",
    vi: "Hôm nay",
    callouts: [
      {
        top: 8.8,
        left: 47,
        en: "Pick a topic from a compact sheet.",
        vi: "Chọn chủ đề trong một bảng gọn.",
      },
      {
        top: 14.4,
        left: 92,
        en: "The date is the title. One line says how many stories the day has and how many are in the brief.",
        vi: "Ngày là tiêu đề. Một dòng cho biết hôm đó có bao nhiêu tin và bao nhiêu tin trong bản tin.",
      },
      {
        top: 71,
        left: 30,
        en: "The brief, in rank order, with key names and numbers highlighted.",
        vi: "Bản tin theo thứ hạng, tên và con số chính được tô màu.",
      },
      {
        top: 91,
        left: 80,
        en: "Today, Feed and Archive tabs, and Search in a tab of its own.",
        vi: "Các tab Hôm nay, Feed, Lưu trữ, và Tìm kiếm ở một tab riêng.",
      },
    ],
  },
  {
    key: "brief",
    en: "Feed",
    vi: "Feed",
    callouts: [
      {
        top: 10.2,
        left: 76,
        en: "One story per page. The counter shows where you are in the day's edition. Swipe up for the next.",
        vi: "Mỗi trang một tin. Bộ đếm cho biết bạn đang ở đâu trong số báo. Vuốt lên để sang tin sau.",
      },
      {
        top: 84.7,
        left: 50,
        en: "Open the whole story.",
        vi: "Mở trang tin đầy đủ.",
      },
      {
        top: 80.5,
        left: 94,
        en: "Share the story.",
        vi: "Chia sẻ tin.",
      },
    ],
  },
  {
    key: "story",
    en: "A story",
    vi: "Một tin",
    callouts: [
      {
        top: 44.6,
        left: 36,
        en: "Switch between Vietnamese and English. The image credit sits beside the switch.",
        vi: "Đổi giữa tiếng Việt và tiếng Anh. Ghi công ảnh nằm cạnh nút đổi.",
      },
      {
        top: 88.6,
        left: 93,
        en: "Tap a hashtag to search it.",
        vi: "Chạm hashtag để tìm.",
      },
      {
        top: 94.5,
        left: 6,
        en: "Every story links to the original article.",
        vi: "Mỗi tin có liên kết tới bài gốc.",
      },
    ],
  },
  {
    key: "share",
    en: "Share as an image",
    vi: "Chia sẻ dạng ảnh",
    callouts: [
      {
        top: 20.5,
        left: 90,
        en: "The story becomes a card, on a background you pick.",
        vi: "Tin thành thẻ ảnh, trên nền bạn chọn.",
      },
      {
        top: 81.3,
        left: 6,
        en: "Change the style, draw with a pencil or add text.",
        vi: "Đổi kiểu, vẽ bằng bút hoặc thêm chữ.",
      },
      {
        top: 10.9,
        left: 70,
        en: "Share the finished image.",
        vi: "Chia sẻ ảnh đã làm xong.",
      },
    ],
  },
  {
    key: "customize",
    en: "Display and text",
    vi: "Hiển thị và chữ",
    callouts: [
      {
        top: 16.1,
        left: 32,
        en: "System, light, cream, gray, dark, black, E-ink or night.",
        vi: "Theo máy, sáng, kem, xám, tối, đen, E-ink hoặc đêm.",
      },
      {
        top: 46,
        left: 21,
        en: "Text size, body font and headline font, with a preview.",
        vi: "Cỡ chữ, kiểu chữ nội dung và tiêu đề, có xem trước.",
      },
      {
        top: 84,
        left: 26,
        en: "Pick the accent color.",
        vi: "Chọn màu nhấn.",
      },
    ],
  },
  {
    key: "calendar",
    en: "Archive",
    vi: "Lưu trữ",
    callouts: [
      {
        top: 9.2,
        left: 47,
        en: "A weekly list or a month calendar of every past edition.",
        vi: "Danh sách theo tuần hoặc lịch tháng của mọi số báo trước đây.",
      },
      {
        top: 58.9,
        left: 54,
        en: "Darker days had more stories.",
        vi: "Ngày càng đậm càng nhiều tin.",
      },
      {
        top: 63,
        left: 40,
        en: "Tap a day to see its highlights.",
        vi: "Chạm một ngày để xem tin nổi bật.",
      },
    ],
  },
];

const SHOT_W = 600;
const SHOT_H = 1304;

/** A number badge, the same on the phone and in the note list. */
function Num({
  n,
  className = "",
  style,
}: {
  n: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span
      aria-hidden
      style={style}
      className={`inline-grid size-[22px] shrink-0 place-items-center rounded-full bg-signal text-[12px] font-semibold tabular-nums text-signal-ink ${className}`}
    >
      {n}
    </span>
  );
}

/**
 * An iPhone drawn in CSS around a real screenshot. The radii are percentages,
 * so the frame scales with its width. The screenshot already holds the status
 * bar; the island sits in its gap. The bezel stays dark in both themes.
 */
function PhoneFrame({
  shot,
  lang,
  eager = false,
  numbered = false,
  className = "",
}: {
  shot: Shot;
  lang: Lang;
  eager?: boolean;
  numbered?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[15%/7%] bg-[#141413] p-[3.2%] shadow-[0_1px_2px_rgb(0_0_0/0.12),0_24px_48px_-16px_rgb(0_0_0/0.35)] ring-1 ring-black/5 dark:ring-white/15 ${className}`}
    >
      <div className="relative rounded-[12.5%/5.8%] bg-black">
        <img
          src={`/media/ios/${shot.key}-${lang}.webp`}
          alt={lang === "vi" ? shot.vi : shot.en}
          width={SHOT_W}
          height={SHOT_H}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : undefined}
          decoding="async"
          className="block h-auto w-full rounded-[12.5%/5.8%]"
        />
        <span
          aria-hidden
          className="absolute top-[1.3%] left-1/2 h-[3.3%] w-[29%] -translate-x-1/2 rounded-full bg-black"
        />
        {numbered &&
          shot.callouts.map((c, i) => (
            <Num
              key={c.en}
              n={i + 1}
              style={{ top: `${c.top}%`, left: `${c.left}%` }}
              className="absolute -translate-x-1/2 -translate-y-1/2 shadow-[0_0_0_2px_#fff,0_2px_6px_rgb(0_0_0/0.35)]"
            />
          ))}
      </div>
    </div>
  );
}

/** Two phones for the top of the page, wide screens only. */
export function IosHeroPhones({ lang }: { lang: Lang }) {
  const [today, brief] = SHOTS;
  return (
    <div
      aria-hidden
      className="relative hidden h-[540px] w-[400px] shrink-0 lg:block"
    >
      <PhoneFrame
        shot={brief}
        lang={lang}
        className="absolute top-8 right-0 w-[230px] rotate-[4deg] opacity-95"
      />
      <PhoneFrame
        shot={today}
        lang={lang}
        eager
        className="absolute top-0 left-0 w-[245px] -rotate-[3deg]"
      />
    </div>
  );
}

/**
 * The screens band: each real screen in a frame, with its title and short
 * numbered notes. A swipeable row on phones, a grid from 768px.
 */
export function IosScreens({ lang }: { lang: Lang }) {
  const vi = lang === "vi";
  return (
    <ul
      className="-mx-4 mt-6 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 md:mx-0 md:grid md:grid-cols-2 md:gap-x-8 md:gap-y-12 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-3"
      aria-label={vi ? "Ảnh chụp màn hình" : "Screenshots"}
    >
      {SHOTS.map((shot, index) => (
        <li
          key={shot.key}
          className="w-[78%] max-w-[300px] shrink-0 snap-center md:w-auto md:max-w-none"
        >
          <figure className="m-0">
            <PhoneFrame
              shot={shot}
              lang={lang}
              // On narrow screens the hero phones are hidden and this is
              // the first picture in view.
              eager={index === 0}
              numbered
              className="mx-auto w-full md:max-w-[270px]"
            />
            <figcaption className="mx-auto mt-5 md:max-w-[270px]">
              <h3 className="text-[15px] font-semibold text-foreground">
                {vi ? shot.vi : shot.en}
              </h3>
              <ol className="mt-2 space-y-2 text-[13.5px] leading-[1.5] text-muted-foreground">
                {shot.callouts.map((c, i) => (
                  <li key={c.en} className="flex gap-2.5">
                    <Num n={i + 1} className="mt-[-1px]" />
                    <span>{vi ? c.vi : c.en}</span>
                  </li>
                ))}
              </ol>
            </figcaption>
          </figure>
        </li>
      ))}
    </ul>
  );
}
