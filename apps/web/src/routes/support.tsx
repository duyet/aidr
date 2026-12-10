import {
  createFileRoute,
  Link,
  stripSearchParams,
} from "@tanstack/react-router";
import { ContentPage, PageSection } from "../components/ContentPage";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import type { RootSearch } from "../lib/locale-routing";
import { localizedPageHead } from "../lib/seo";
import type { Lang } from "../lib/types";

export const Route = createFileRoute("/support")({
  search: {
    middlewares: [stripSearchParams<RootSearch>(["lang", "locale"])],
  },
  head: ({ match }) => {
    const lang = match.context.lang;
    return localizedPageHead({
      path: "/support",
      title: lang === "vi" ? "Hỗ trợ | aidr.today" : "Support | aidr.today",
      description:
        lang === "vi"
          ? "Trợ giúp cho trang web AI;DR, ứng dụng iPhone và tiện ích Chrome, và cách liên hệ với chúng tôi."
          : "Help for the AI;DR website, iPhone app and Chrome extension, and how to reach us.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: SupportPage,
});

export const SECTIONS: Record<Lang, [string, string][]> = {
  en: [
    [
      "iPhone app: what it is",
      "AI;DR for iPhone shows the day's ranked AI news in English and Vietnamese, with offline reading and optional notifications. It needs iOS 18 or later and is for iPhone only. Reading needs no account. Get it free on the App Store: search “AI;DR”, or open aidr.today/ios for the link and a QR code.",
    ],
    [
      "A summary or translation is wrong",
      "Every summary and translation is written by AI and can be wrong. Open the story and use Read source to check the original. Email us the story link and what is wrong, and we fix or remove it.",
    ],
    [
      "Remove a source or a picture",
      "Publishers can ask us to stop showing their headlines or pictures. Email the domain or the story link and we remove it.",
    ],
    [
      "iPhone app: the daily edition does not arrive",
      "Open the app, tap the settings button (the sliders icon) at the top of Today, then Notifications. Turn on Allow notifications, then Daily edition, and pick a Time. If notifications are off in iPhone Settings > Notifications > AI;DR, turn them on there. The app finds a new edition when you open it or when iPhone refreshes it in the background, so a notification can arrive late. Open the app now and then.",
    ],
    [
      "iPhone app: stories look old or say Offline",
      "The app shows the edition it saved last when there is no network, with the time it was saved. Pull down on Today to refresh once you are online again.",
    ],
    [
      "Your data",
      "The iPhone app and the Chrome extension keep your settings on your device only. Deleting the app or the extension deletes them. Reading needs no account. Signing in is optional. To delete your account, sign in, then in the app open Settings (the sliders button on Today), Privacy, Delete account, or go to aidr.today/account. See the privacy page for what the website and the API record.",
    ],
  ],
  vi: [
    [
      "Ứng dụng iPhone là gì",
      "AI;DR cho iPhone đưa tin AI trong ngày đã xếp hạng, bằng tiếng Anh và tiếng Việt. Ứng dụng đọc được khi không có mạng và gửi thông báo nếu bạn bật. Ứng dụng cần iOS 18 trở lên và chỉ chạy trên iPhone. Đọc tin không cần tài khoản. Tải miễn phí trên App Store: tìm “AI;DR”, hoặc mở aidr.today/ios để có liên kết và mã QR.",
    ],
    [
      "Tóm tắt hoặc bản dịch bị sai",
      "Mọi bản tóm tắt và bản dịch đều do AI viết, nên có thể sai. Mở tin rồi mở bài gốc để đối chiếu. Gửi email cho chúng tôi kèm link tin và chỗ sai, chúng tôi sẽ sửa hoặc gỡ.",
    ],
    [
      "Gỡ một nguồn hoặc một ảnh",
      "Trang nguồn có thể yêu cầu chúng tôi ngừng hiện tiêu đề hoặc ảnh của họ. Gửi email kèm tên miền hoặc link tin, chúng tôi sẽ gỡ.",
    ],
    [
      "Ứng dụng iPhone: không nhận được bản tin hằng ngày",
      "Mở ứng dụng, chạm nút cài đặt (biểu tượng thanh trượt) ở đầu tab Hôm nay, rồi chọn Thông báo. Bật Cho phép thông báo, rồi Bản tin hằng ngày, và chọn Giờ nhận. Nếu thông báo đang tắt trong Cài đặt iPhone > Thông báo > AI;DR, hãy bật ở đó. Ứng dụng chỉ thấy bản tin mới khi bạn mở nó hoặc khi iPhone làm mới ở chế độ nền, nên thông báo có thể đến trễ. Thỉnh thoảng hãy mở ứng dụng.",
    ],
    [
      "Ứng dụng iPhone: tin cũ hoặc hiện Ngoại tuyến",
      "Khi không có mạng, ứng dụng hiện bản tin lưu gần nhất kèm giờ lưu. Có mạng lại thì kéo xuống ở Hôm nay để làm mới.",
    ],
    [
      "Dữ liệu của bạn",
      "Ứng dụng iPhone và tiện ích Chrome chỉ lưu cài đặt trên thiết bị của bạn. Xóa ứng dụng hoặc tiện ích là xóa luôn các cài đặt đó. Đọc tin không cần tài khoản, đăng nhập là tùy chọn. Để xóa tài khoản, hãy đăng nhập, rồi trong ứng dụng mở Cài đặt (nút thanh trượt ở tab Hôm nay), Quyền riêng tư, Xóa tài khoản, hoặc vào aidr.today/account. Trang quyền riêng tư cho biết trang web và API ghi lại những gì.",
    ],
  ],
};

const COPY = {
  en: {
    title: "Support",
    lede: "Help for the AI;DR website, iPhone app and Chrome extension. Email",
    reply: "We answer within a few days.",
    privacy: "Privacy",
    terms: "Terms",
    about: "About",
  },
  vi: {
    title: "Hỗ trợ",
    lede: "Trợ giúp cho trang web AI;DR, ứng dụng iPhone và tiện ích Chrome. Email",
    reply: "Chúng tôi trả lời trong vài ngày.",
    privacy: "Quyền riêng tư",
    terms: "Điều khoản",
    about: "Giới thiệu",
  },
} as const;

function SupportPage() {
  const lang = useLang();
  const copy = COPY[lang];
  return (
    <ContentPage
      title={copy.title}
      lede={
        <>
          {copy.lede} <a href="mailto:me@duyet.net">me@duyet.net</a>.{" "}
          {copy.reply}
        </>
      }
    >
      {SECTIONS[lang].map(([title, body]) => (
        <PageSection key={title} title={title}>
          <p>{body}</p>
        </PageSection>
      ))}
      <p>
        <Link to="/privacy">{copy.privacy}</Link>
        {" · "}
        <Link to="/terms">{copy.terms}</Link>
        {" · "}
        <Link to="/about">{copy.about}</Link>
      </p>
    </ContentPage>
  );
}
