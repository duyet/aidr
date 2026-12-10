import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ALargeSmall,
  Bell,
  CalendarDays,
  Eye,
  GalleryHorizontal,
  Hash,
  Languages,
  Newspaper,
  PlayCircle,
  Search,
  Share2,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";
import { AppStoreBadge, AppStoreQr } from "../components/AppStoreInstall";
import { Bi } from "../components/Bi";
import { track } from "../lib/analytics/track";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { PAGE_LEAD, PAGE_TITLE, PANEL, SECTION_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import { EXTENSION_PATH, IOS_TESTFLIGHT_URL } from "../lib/site";

export const Route = createFileRoute("/ios")({
  head: ({ match }) => {
    const lang = match.context.lang;
    return localizedPageHead({
      path: "/ios",
      title:
        lang === "vi"
          ? "AI;DR cho iPhone | Tin AI mỗi ngày"
          : "AI;DR for iPhone | Daily AI news",
      description:
        lang === "vi"
          ? "Ứng dụng iPhone của AI;DR: bản tin AI đã xếp hạng bằng tiếng Anh và tiếng Việt, đọc offline, thông báo bản tin hằng ngày, đọc tin không cần tài khoản."
          : "The AI;DR iPhone app: the ranked AI digest in English and Vietnamese, offline reading, a daily edition notification, no account needed to read.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: IosPage,
});

export const FEATURES: {
  icon: typeof Newspaper;
  en: [string, string];
  vi: [string, string];
}[] = [
  {
    icon: Newspaper,
    en: [
      "Today",
      "A short brief first, then the rest of the day and earlier days. Pick a topic from a compact sheet.",
    ],
    vi: [
      "Hôm nay",
      "Bản tin ngắn ở đầu, rồi các tin còn lại trong ngày và những ngày trước. Chọn chủ đề trong một bảng gọn.",
    ],
  },
  {
    icon: GalleryHorizontal,
    en: [
      "Feed",
      "The day's edition, one story per page. Swipe up for the next.",
    ],
    vi: [
      "Feed",
      "Số báo trong ngày, mỗi trang một tin. Vuốt lên để sang tin sau.",
    ],
  },
  {
    icon: Search,
    en: [
      "Search",
      "A tab of its own for headlines, summaries, tags and sources. Small typos are fine.",
    ],
    vi: [
      "Tìm kiếm",
      "Một tab riêng để tìm trong tiêu đề, tóm tắt, thẻ và nguồn. Gõ sai nhẹ vẫn ra.",
    ],
  },
  {
    icon: CalendarDays,
    en: ["Archive", "A calendar and a weekly list of every past edition."],
    vi: ["Lưu trữ", "Lịch và danh sách theo tuần của mọi số báo trước đây."],
  },
  {
    icon: ShieldCheck,
    en: [
      "Sources",
      "Every story shows where it came from and links to the original article. The image credit sits beside the language switch.",
    ],
    vi: [
      "Nguồn",
      "Mỗi tin cho biết nguồn gốc và có liên kết tới bài gốc. Ghi công ảnh nằm cạnh nút đổi ngôn ngữ.",
    ],
  },
  {
    icon: PlayCircle,
    en: ["Story video", "Play a story's video right in the story."],
    vi: ["Video của tin", "Xem video của tin ngay trong trang tin."],
  },
  {
    icon: Hash,
    en: [
      "Hashtags",
      "Tap a hashtag or a highlighted keyword to search it. You can select and copy a headline.",
    ],
    vi: [
      "Hashtag",
      "Chạm hashtag hoặc từ khóa được tô để tìm. Bạn có thể chọn và sao chép tiêu đề.",
    ],
  },
  {
    icon: Eye,
    en: [
      "Story preview",
      "Long-press a story to peek at it before you open it.",
    ],
    vi: ["Xem nhanh tin", "Nhấn giữ một tin để xem trước khi mở."],
  },
  {
    icon: Share2,
    en: [
      "Share as an image",
      "Turn a story into a card with your own background, add text and draw on it with a pencil.",
    ],
    vi: [
      "Chia sẻ dạng ảnh",
      "Biến một tin thành thẻ ảnh với nền do bạn chọn, thêm chữ và vẽ lên bằng bút.",
    ],
  },
  {
    icon: WifiOff,
    en: [
      "Offline reading",
      "The last edition and the stories you opened stay on your iPhone.",
    ],
    vi: [
      "Đọc offline",
      "Số báo gần nhất và các tin đã mở nằm sẵn trên iPhone.",
    ],
  },
  {
    icon: Bell,
    en: [
      "Notifications",
      "The daily edition at a time you pick, trending stories and the weekly edition. They are local notifications, off until you allow them in Settings.",
    ],
    vi: [
      "Thông báo",
      "Bản tin hằng ngày vào giờ bạn chọn, tin Trending và bản tin tuần. Đây là thông báo cục bộ, tắt cho đến khi bạn cho phép trong Cài đặt.",
    ],
  },
  {
    icon: ALargeSmall,
    en: [
      "Display and text",
      "Light, cream, gray, dark, black, E-ink or night. Change the text size, the fonts and the accent color.",
    ],
    vi: [
      "Hiển thị và chữ",
      "Sáng, kem, xám, tối, đen, E-ink hoặc đêm. Đổi cỡ chữ, kiểu chữ và màu nhấn.",
    ],
  },
  {
    icon: Languages,
    en: [
      "English and Vietnamese",
      "Each language is its own edition, not a translation on the fly.",
    ],
    vi: [
      "Tiếng Anh và tiếng Việt",
      "Mỗi ngôn ngữ là một số báo riêng, không dịch tại chỗ.",
    ],
  },
];

/**
 * In-app screens from the live-edition App Store capture (real story pictures),
 * one set per language, resized to 600 x 1304. Read from
 * `public/media/ios/<key>-<lang>.webp`, so the files expected are
 * today, brief, story, share, customize and calendar, each as `-en` and `-vi`.
 * They come from the ios-screenshots artifact: today = 02-today, brief =
 * 01-feed, story = 03-story, share = 04-share, customize = 07-customize,
 * calendar = 06-calendar. Refresh them from the next capture the same way.
 */
const SHOTS: { key: string; en: string; vi: string }[] = [
  {
    key: "today",
    en: "Today: the day's brief",
    vi: "Hôm nay: bản tin ngắn",
  },
  {
    key: "brief",
    en: "Feed: one story at a time",
    vi: "Feed: mỗi lần một tin",
  },
  { key: "story", en: "A story with its sources", vi: "Một tin kèm nguồn" },
  {
    key: "share",
    en: "Make a share card your way",
    vi: "Tự chỉnh thẻ ảnh để chia sẻ",
  },
  { key: "customize", en: "Read it your way", vi: "Đọc theo cách của bạn" },
  { key: "calendar", en: "Every past edition", vi: "Mọi số báo trước đây" },
];

function Screenshots({ lang }: { lang: "en" | "vi" }) {
  return (
    <ul
      className="mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto pb-3"
      aria-label={lang === "vi" ? "Ảnh chụp màn hình" : "Screenshots"}
    >
      {SHOTS.map((s) => {
        const caption = lang === "vi" ? s.vi : s.en;
        return (
          <li key={s.key} className="w-[200px] shrink-0 snap-start">
            <img
              src={`/media/ios/${s.key}-${lang}.webp`}
              alt={caption}
              width={600}
              height={1304}
              loading="lazy"
              decoding="async"
              className="w-full rounded-[22px] border border-border bg-muted"
            />
            <p className="mt-2 text-[13px] text-muted-foreground">{caption}</p>
          </li>
        );
      })}
    </ul>
  );
}

function Section({
  title,
  children,
}: {
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-10">
      <h2 className={SECTION_TITLE}>{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-[1.6] text-muted-foreground">
        {children}
      </div>
    </section>
  );
}

function IosPage() {
  const lang = useLang();
  return (
    <div className="pt-5 pb-10 max-sm:pt-4">
      <div className="flex items-center gap-4">
        <img
          src="/logo-icon.png"
          alt=""
          width={56}
          height={56}
          className="size-14 shrink-0 rounded-[12px]"
        />
        <h1 className={PAGE_TITLE}>
          <Bi en="AI;DR for iPhone" vi="AI;DR cho iPhone" />
        </h1>
      </div>
      <p className={`mt-3 max-w-3xl ${PAGE_LEAD}`}>
        <Bi
          en="One ranked edition of AI news a day, in English and Vietnamese. Every story has a short summary and a link to the original."
          vi="Mỗi ngày một số báo tin AI đã xếp hạng, bằng tiếng Anh và tiếng Việt. Mỗi tin có bản tóm tắt ngắn và liên kết tới bài gốc."
        />
      </p>

      <Bi
        as="p"
        className="mt-4 text-[13px] text-muted-foreground"
        en="iPhone only. Needs iOS 18 or later. Reading needs no account."
        vi="Chỉ dành cho iPhone. Cần iOS 18 trở lên. Đọc tin không cần tài khoản."
      />

      <div className="mt-5 flex flex-wrap items-center gap-x-8 gap-y-4">
        <AppStoreBadge lang={lang} placement="ios_page" />
        <AppStoreQr lang={lang} size={96} />
      </div>

      <Screenshots lang={lang} />

      <Section title={<Bi en="What is in the app" vi="Trong ứng dụng có gì" />}>
        <ul className="grid gap-3 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <li key={f.en[0]} className={`${PANEL} flex items-start gap-3 p-4`}>
              <f.icon
                className="mt-0.5 size-[18px] shrink-0 text-foreground"
                aria-hidden
              />
              <div>
                <p className="font-semibold text-foreground">
                  <Bi en={f.en[0]} vi={f.vi[0]} />
                </p>
                <p className="mt-0.5 text-[14px]">
                  <Bi en={f.en[1]} vi={f.vi[1]} />
                </p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={<Bi en="Good to know" vi="Điều cần biết" />}>
        <p>
          <Bi
            en="Summaries and translations are written by AI and can be wrong. For anything that matters, open the original."
            vi="Bản tóm tắt và bản dịch do AI viết nên có thể sai. Với điều quan trọng, hãy mở bài gốc."
          />
        </p>
        <p>
          <Bi
            en="Need help? Email me@duyet.net, or see Support and FAQ below."
            vi="Cần giúp đỡ? Gửi email tới me@duyet.net, hoặc xem Hỗ trợ và câu hỏi thường gặp bên dưới."
          />
        </p>
        <p>
          <Bi
            en="Want upcoming builds before they reach the App Store?"
            vi="Muốn dùng các bản mới trước khi lên App Store?"
          />{" "}
          <a
            href={IOS_TESTFLIGHT_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              track("nav_click", { to: "testflight", placement: "ios_page" })
            }
            className="text-accent underline underline-offset-2 hover:no-underline"
          >
            <Bi
              en="Join the TestFlight beta"
              vi="Tham gia bản beta TestFlight"
            />
          </a>
          .
        </p>
      </Section>

      <Section title={<Bi en="Your privacy" vi="Quyền riêng tư" />}>
        <p>
          <Bi
            en="Reading needs no account. Signing in is optional; you can delete your account in the app under Settings, Privacy, Delete account. The app loads no third-party analytics, advertising or tracking code, and sends only anonymous counts you can turn off in Settings. Your language, text size and notification time stay on your iPhone."
            vi="Đọc tin không cần tài khoản. Đăng nhập là tùy chọn, và bạn xóa được tài khoản ngay trong ứng dụng: Cài đặt, Quyền riêng tư, Xóa tài khoản. Ứng dụng không tải mã phân tích, quảng cáo hay theo dõi của bên thứ ba, và chỉ gửi các lượt đếm ẩn danh mà bạn tắt được trong Cài đặt. Ngôn ngữ, cỡ chữ và giờ thông báo chỉ nằm trên iPhone của bạn."
          />{" "}
          <Link
            to="/privacy"
            hash="iphone-app"
            className="text-accent underline underline-offset-2 hover:no-underline"
          >
            <Bi
              en="Read the privacy policy"
              vi="Đọc chính sách quyền riêng tư"
            />
          </Link>
          .
        </p>
      </Section>

      <p className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground max-sm:mt-7 max-sm:-mb-3 max-sm:gap-y-0">
        <Link
          to="/support"
          className="text-accent underline underline-offset-2 hover:no-underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
        >
          <Bi en="Support and FAQ" vi="Hỗ trợ và câu hỏi thường gặp" />
        </Link>
        <Link
          to={EXTENSION_PATH}
          search={{ lang }}
          className="text-accent underline underline-offset-2 hover:no-underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
        >
          <Bi en="Chrome extension" vi="Tiện ích Chrome" />
        </Link>
      </p>
    </div>
  );
}
