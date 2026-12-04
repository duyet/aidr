import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Bell,
  CalendarDays,
  GalleryHorizontal,
  Languages,
  Newspaper,
  Share2,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";
import { Bi } from "../components/Bi";
import { track } from "../lib/analytics/track";
import { headRouteInput } from "../lib/head-route";
import { iosInstallLabel, iosSmartBannerMeta } from "../lib/ios-app";
import { useLang } from "../lib/lang-context";
import { PAGE_LEAD, PAGE_TITLE, PANEL, SECTION_TITLE } from "../lib/page-style";
import { localizedPageHead } from "../lib/seo";
import { EXTENSION_PATH, IOS_INSTALL_URL } from "../lib/site";

export const Route = createFileRoute("/ios")({
  head: ({ match }) => {
    const lang = match.context.lang;
    const head = localizedPageHead({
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
    return { ...head, meta: [...head.meta, ...iosSmartBannerMeta()] };
  },
  component: IosPage,
});

const FEATURES: {
  icon: typeof Newspaper;
  en: [string, string];
  vi: [string, string];
}[] = [
  {
    icon: Newspaper,
    en: [
      "Today",
      "The day's stories in ranked order, with topic filters and search.",
    ],
    vi: [
      "Hôm nay",
      "Tin trong ngày theo thứ tự xếp hạng, có bộ lọc chủ đề và tìm kiếm.",
    ],
  },
  {
    icon: GalleryHorizontal,
    en: ["Brief", "Swipe through the day's digest one story at a time."],
    vi: ["Tóm tắt", "Vuốt qua bản tin của ngày, từng tin một."],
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
      "Every story shows where it came from and opens the original.",
    ],
    vi: ["Nguồn", "Mỗi tin cho biết nguồn gốc và mở được bài gốc."],
  },
  {
    icon: Share2,
    en: [
      "Share as an image",
      "Turn a story into a card, with your own background and text sizes.",
    ],
    vi: [
      "Chia sẻ dạng ảnh",
      "Biến một tin thành thẻ ảnh, tự chọn nền và cỡ chữ.",
    ],
  },
  {
    icon: WifiOff,
    en: [
      "Offline reading",
      "The last edition and the stories you saved stay on your iPhone.",
    ],
    vi: [
      "Đọc offline",
      "Số báo gần nhất và các tin đã lưu nằm sẵn trên iPhone.",
    ],
  },
  {
    icon: Bell,
    en: [
      "Daily edition notification",
      "Pick a time. It is a local notification, off until you turn it on in Settings.",
    ],
    vi: [
      "Thông báo bản tin hằng ngày",
      "Chọn giờ. Đây là thông báo cục bộ, tắt cho đến khi bạn bật trong Cài đặt.",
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

/** In-app screens from the App Store fixture capture (no publisher photos), one set per language, all 1206 x 2622. */
const SHOTS: { key: string; en: string; vi: string }[] = [
  {
    key: "today",
    en: "Today: the ranked stories",
    vi: "Hôm nay: tin đã xếp hạng",
  },
  {
    key: "brief",
    en: "AI;DR: the day's digest",
    vi: "AI;DR: bản tin trong ngày",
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

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        <a
          href={IOS_INSTALL_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() =>
            track("nav_click", { to: "testflight", placement: "ios_page" })
          }
          className="btn-primary"
        >
          {iosInstallLabel(lang)}
          <ArrowUpRight aria-hidden />
        </a>
        <Bi
          as="span"
          className="text-[13px] text-muted-foreground"
          en="iPhone only. Needs iOS 18 or later and Apple's free TestFlight app."
          vi="Chỉ dành cho iPhone. Cần iOS 18 trở lên và ứng dụng TestFlight miễn phí của Apple."
        />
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

      <Section
        title={
          <Bi en="Beta, and what to expect" vi="Bản beta và điều cần biết" />
        }
      >
        <p>
          <Bi
            en="The app is on TestFlight for now. Open the link on your iPhone, install TestFlight if you do not have it, then tap Accept and Install."
            vi="Hiện ứng dụng có trên TestFlight. Mở liên kết trên iPhone, cài TestFlight nếu chưa có, rồi chạm Accept và Install."
          />
        </p>
        <p>
          <Bi
            en="Summaries and translations are written by AI and can be wrong. For anything that matters, open the original."
            vi="Bản tóm tắt và bản dịch do AI viết nên có thể sai. Với điều quan trọng, hãy mở bài gốc."
          />
        </p>
      </Section>

      <Section title={<Bi en="Your privacy" vi="Quyền riêng tư" />}>
        <p>
          <Bi
            en="Reading needs no account. Suggest a story uses an optional aidr.today website account, which you can delete in the app under Settings, Delete aidr.today account. The app loads no analytics, advertising or tracking code. Your language, text size and notification time stay on your iPhone."
            vi="Đọc tin không cần tài khoản. Gợi ý tin dùng tài khoản aidr.today trên website, không bắt buộc, và bạn xoá được ngay trong ứng dụng: Cài đặt, Xoá tài khoản aidr.today. Ứng dụng không tải mã phân tích, quảng cáo hay theo dõi. Ngôn ngữ, cỡ chữ và giờ thông báo chỉ nằm trên iPhone của bạn."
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

      <p className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
        <Link
          to="/support"
          className="text-accent underline underline-offset-2 hover:no-underline"
        >
          <Bi en="Support and FAQ" vi="Hỗ trợ và câu hỏi thường gặp" />
        </Link>
        <Link
          to={EXTENSION_PATH}
          search={{ lang }}
          className="text-accent underline underline-offset-2 hover:no-underline"
        >
          <Bi en="Chrome extension" vi="Tiện ích Chrome" />
        </Link>
      </p>
    </div>
  );
}
