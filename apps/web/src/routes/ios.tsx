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
          ? "Ứng dụng iPhone của AI;DR: bản tin AI đã xếp hạng bằng tiếng Anh và tiếng Việt, đọc offline, nhắc mỗi ngày, không cần tài khoản."
          : "The AI;DR iPhone app: the ranked AI digest in English and Vietnamese, offline reading, one daily reminder, no account.",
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
      "One daily reminder",
      "Pick a time. It is a local notification, off until you turn it on.",
    ],
    vi: [
      "Nhắc mỗi ngày",
      "Chọn giờ. Đây là thông báo cục bộ, tắt cho đến khi bạn bật.",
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
            en="The app is in a public beta on TestFlight while it waits for the App Store. Open the link on your iPhone, install TestFlight if you do not have it, then tap Accept and Install."
            vi="Ứng dụng đang ở bản beta công khai trên TestFlight trong lúc chờ lên App Store. Mở liên kết trên iPhone, cài TestFlight nếu chưa có, rồi chạm Accept và Install."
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
            en="No account and no sign-in. The app loads no analytics, advertising or tracking code. Your language, text size and reminder time stay on your iPhone."
            vi="Không có tài khoản, không cần đăng nhập. Ứng dụng không tải mã phân tích, quảng cáo hay theo dõi. Ngôn ngữ, cỡ chữ và giờ nhắc chỉ nằm trên iPhone của bạn."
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
