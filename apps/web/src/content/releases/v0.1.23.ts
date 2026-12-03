import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.23",
  date: "2026-12-04",
  from: "2026-12-01",
  to: "2026-12-04",
  compare: { base: "web-v0.1.22", head: "web-v0.1.23" },
  title: {
    en: "AI;DR for iPhone, and the day's video up front",
    vi: "AI;DR trên iPhone, và video của ngày ngay đầu trang",
  },
  intro: {
    en: "The iPhone app has its own page, and the site links to it from the footer, the menus and every story. The homepage now opens with the day's video when there is one, and that video starts in the morning instead of the evening. You can also delete your aidr.today account yourself, and links you paste to suggest a story survive sign-in.",
    vi: "Ứng dụng iPhone đã có trang riêng, và trang web dẫn tới đó từ chân trang, menu và mọi trang tin. Trang chủ giờ mở đầu bằng video của ngày khi có, và video này được làm từ buổi sáng thay vì buổi tối. Bạn cũng có thể tự xóa tài khoản aidr.today, còn link bạn dán để gợi ý tin không bị mất sau khi đăng nhập.",
  },
  stats: [
    { value: "2", label: { en: "new pages", vi: "trang mới" } },
    { value: "5", label: { en: "features", vi: "tính năng" } },
    { value: "7", label: { en: "fixes", vi: "bản sửa lỗi" } },
  ],
  cover: {
    src: "/releases/v0.1.23/cover.webp",
    width: 1440,
    height: 900,
    alt: {
      en: "The aidr.today/ios page on Dec 4, 2026: AI;DR for iPhone, a Join the iPhone beta (TestFlight) button, and five app screens for Today, the AI;DR digest, a story, the share card editor and the reading settings.",
      vi: "Trang aidr.today/ios ngày 4/12/2026: AI;DR cho iPhone, nút tham gia bản thử nghiệm qua TestFlight, và năm màn hình ứng dụng gồm Hôm nay, bản tóm tắt AI;DR, một trang tin, phần tạo ảnh chia sẻ và tùy chỉnh cách đọc.",
    },
  },
  highlights: [
    {
      label: {
        en: "A page for the iPhone app",
        vi: "Trang riêng cho ứng dụng iPhone",
      },
      text: {
        en: "aidr.today/ios shows what the app does, with real screens, and links to the TestFlight beta. It needs iOS 18 or later. The footer, the menus, the homepage, story pages, About and the Chrome page all link to it.",
        vi: "aidr.today/ios giới thiệu ứng dụng bằng ảnh màn hình thật và có link tham gia bản thử nghiệm qua TestFlight. Ứng dụng cần iOS 18 trở lên. Chân trang, menu, trang chủ, trang tin, trang Giới thiệu và trang tiện ích Chrome đều dẫn tới trang này.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "The day's video on the homepage",
        vi: "Video của ngày trên trang chủ",
      },
      text: {
        en: "When the day's video is ready, the homepage leads with it, in your language. The video run now starts in the morning after the digest goes out. Before, it often landed in the evening, or after midnight under the next day's date.",
        vi: "Khi video của ngày đã sẵn sàng, trang chủ đặt nó lên đầu, đúng ngôn ngữ bạn đọc. Lượt làm video giờ bắt đầu vào buổi sáng, sau khi bản tin được gửi. Trước đây video thường lên vào buổi tối, có hôm sau nửa đêm và mang ngày hôm sau.",
      },
      href: "/",
    },
    {
      label: { en: "Delete your account", vi: "Tự xóa tài khoản" },
      text: {
        en: "Signed-in readers can open aidr.today/account and delete their account there, without writing to us.",
        vi: "Bạn đọc đã đăng nhập có thể vào aidr.today/account và tự xóa tài khoản, không cần gửi thư cho chúng tôi.",
      },
      href: "/account",
    },
    {
      label: { en: "Suggesting a story is easier", vi: "Gợi ý tin dễ hơn" },
      text: {
        en: "A link in the address, as in /contribute/new?url=, fills the form for you, and it is still there after you sign in. The suggest page also shows a working sign-in link while the sign-in box loads.",
        vi: "Link nằm trong địa chỉ, ví dụ /contribute/new?url=, sẽ tự điền vào biểu mẫu và vẫn còn đó sau khi bạn đăng nhập. Trang gợi ý tin cũng có sẵn link đăng nhập dùng được trong lúc khung đăng nhập đang tải.",
      },
      href: "/contribute/new",
    },
    {
      label: {
        en: "Vietnamese on time again",
        vi: "Bản tiếng Việt lại lên đúng giờ",
      },
      text: {
        en: "The first translation model ran out of quota and many stories got their Vietnamese text late. A second model now takes over when the first fails.",
        vi: "Model dịch đầu tiên hết hạn mức, nên nhiều tin có bản tiếng Việt muộn. Giờ model thứ hai sẽ dịch thay khi model đầu lỗi.",
      },
      href: "/release#algorithm",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "New /ios page for the iPhone app, linked from the footer, menus, homepage, stories, About and the Chrome page.",
        vi: "Thêm trang /ios cho ứng dụng iPhone, có link từ chân trang, menu, trang chủ, trang tin, trang Giới thiệu và trang tiện ích Chrome.",
      },
      commit: "414a488",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "New /account page where a signed-in reader can delete their account.",
        vi: "Thêm trang /account để bạn đọc đã đăng nhập tự xóa tài khoản.",
      },
      commit: "7b47797",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The homepage leads with the day's video in your language.",
        vi: "Trang chủ đặt video của ngày lên đầu, đúng ngôn ngữ bạn đọc.",
      },
      commit: "ddc4e13",
    },
    {
      kind: "feature",
      scope: "video",
      text: {
        en: "The daily video starts in the morning after the digest, not in the evening.",
        vi: "Video hằng ngày bắt đầu làm vào buổi sáng sau bản tin, không còn đợi tới tối.",
      },
      commit: "36dd747",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "A link in /contribute/new?url= fills the suggest form.",
        vi: "Link trong /contribute/new?url= tự điền vào biểu mẫu gợi ý tin.",
      },
      commit: "6d9b007",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "A pasted link stays in the suggest form after sign-in, and the page shows a sign-in link before the sign-in box loads.",
        vi: "Link đã dán vẫn còn trong biểu mẫu gợi ý sau khi đăng nhập, và trang có link đăng nhập trước khi khung đăng nhập tải xong.",
      },
      commit: "44e40f8",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "The suggest page title is in Vietnamese on the Vietnamese site.",
        vi: "Tiêu đề trang gợi ý tin hiện bằng tiếng Việt trên trang tiếng Việt.",
      },
      commit: "c06d7e6",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "RSS feeds never show an English summary on a Vietnamese story, or the reverse.",
        vi: "Feed RSS không còn hiện tóm tắt tiếng Anh ở tin tiếng Việt, hay ngược lại.",
      },
      commit: "c7f7f94",
    },
    {
      kind: "fix",
      scope: "ingest",
      text: {
        en: "Titles from xAI and Anthropic show apostrophes and quotes instead of codes like &#8217;.",
        vi: "Tiêu đề tin từ xAI và Anthropic hiện đúng dấu nháy, không còn mã như &#8217;.",
      },
      commit: "1e1ae4d",
    },
    {
      kind: "fix",
      scope: "ingest",
      text: {
        en: "Hugging Face stories are still found right after midnight UTC, before that day's list is published.",
        vi: "Tin từ Hugging Face vẫn được lấy ngay sau nửa đêm giờ UTC, trước khi danh sách của ngày đó được công bố.",
      },
      commit: "d32506c",
    },
    {
      kind: "fix",
      scope: "mail",
      text: {
        en: "If your confirm email never came, signing up again sends a new one.",
        vi: "Nếu không nhận được email xác nhận, bạn đăng ký lại sẽ nhận email mới.",
      },
      commit: "fe1448c",
    },
    {
      kind: "fix",
      scope: "telegram",
      text: {
        en: "When a site refuses to share its pictures, the next Telegram posts from it go out as text right away.",
        vi: "Khi trang nguồn không cho lấy ảnh, các bài đăng Telegram tiếp theo từ trang đó được gửi ngay dạng chữ.",
      },
      commit: "171effe",
    },
    {
      kind: "perf",
      scope: "web",
      text: {
        en: "Story pages older than three days stay cached for 8 hours instead of 5 minutes, so they open faster.",
        vi: "Trang tin cũ hơn ba ngày được lưu đệm 8 giờ thay vì 5 phút, nên mở nhanh hơn.",
      },
      commit: "c8effa0",
    },
  ],
};
