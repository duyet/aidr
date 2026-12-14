import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.23",
  date: "2026-12-10",
  from: "2026-12-02",
  to: "2026-12-10",
  compare: { base: "web-v0.1.22", head: "web-v0.1.23" },
  title: {
    en: "A card grid on the web, a new design on iPhone",
    vi: "Web có lưới thẻ, iPhone có giao diện mới",
  },
  intro: {
    en: "The home page is now a card grid. The iPhone app has a new design in version 0.1.26, which is on TestFlight and waiting for App Review. Every story also has a one-sentence summary in English and in Vietnamese.",
    vi: "Trang chủ giờ là lưới thẻ. Ứng dụng iPhone có giao diện mới ở bản 0.1.26, đã lên TestFlight và đang chờ Apple duyệt. Mỗi tin cũng có tóm tắt một câu bằng tiếng Anh và tiếng Việt.",
  },
  stats: [
    {
      value: "4",
      label: {
        en: "tabs in the iPhone app",
        vi: "tab trong ứng dụng iPhone",
      },
    },
    {
      value: "140",
      label: {
        en: "characters, English summary",
        vi: "ký tự, tóm tắt tiếng Anh",
      },
    },
    {
      value: "160",
      label: {
        en: "characters, Vietnamese summary",
        vi: "ký tự, tóm tắt tiếng Việt",
      },
    },
  ],
  highlights: [
    {
      label: {
        en: "A card grid on the home page",
        vi: "Trang chủ dạng lưới thẻ",
      },
      text: {
        en: "The day opens with a lead story and six picture cards, then lists the rest in two columns. The header shows the date and its story count, with buttons for the days before and after. Load more adds one earlier day per press and needs a free account.",
        vi: "Mỗi ngày mở đầu bằng một tin chính và sáu thẻ có ảnh, các tin còn lại xếp thành hai cột. Đầu trang hiện ngày, số tin, cùng nút sang ngày trước và ngày sau. Mỗi lần bấm Xem thêm sẽ hiện thêm một ngày cũ hơn, cần tài khoản miễn phí.",
      },
      href: "/",
    },
    {
      label: {
        en: "A new design for iPhone",
        vi: "iPhone có giao diện mới",
      },
      text: {
        en: "Four tabs: Today, Feed, Archive and Search. Today starts with a short brief, lists every other story of the day under it, and loads earlier days one tap at a time. Topics are picked from a compact sheet. This is iPhone 0.1.26, on TestFlight and waiting for App Review.",
        vi: "Ứng dụng có bốn tab: Hôm nay, Feed, Lưu trữ và Tìm kiếm. Tab Hôm nay mở bằng bản tin ngắn, bên dưới là các tin còn lại trong ngày, và mỗi lần chạm sẽ tải thêm một ngày trước. Chủ đề được chọn trong một bảng gọn. Đây là bản iPhone 0.1.26, đã có trên TestFlight và đang chờ Apple duyệt.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "A new story page on iPhone",
        vi: "Trang tin mới trên iPhone",
      },
      text: {
        en: "Only the topic and age sit above the headline. Read original, aidr.today, like, sources and share are inside the page, under the tags. Videos play on the page, and you can report a broken or wrong picture or video. In 0.1.26.",
        vi: "Phía trên tiêu đề chỉ còn chủ đề và thời gian. Các nút đọc bài gốc, mở trên aidr.today, thích, xem nguồn và chia sẻ nằm ngay trong trang, dưới hashtag. Video phát tại chỗ, và bạn có thể báo ảnh hoặc video lỗi. Có trong bản 0.1.26.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Tap a hashtag or keyword to search",
        vi: "Chạm hashtag hoặc từ khóa để tìm",
      },
      text: {
        en: "On iPhone, a tapped hashtag opens the Search tab with that tag. Search covers headlines, summaries, tags and sources, and forgives small typos.",
        vi: "Trên iPhone, chạm một hashtag sẽ mở tab Tìm kiếm với đúng thẻ đó. Tìm kiếm quét tiêu đề, tóm tắt, thẻ và nguồn, và vẫn ra kết quả khi gõ sai nhẹ.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "A Newspaper theme",
        vi: "Giao diện Báo giấy",
      },
      text: {
        en: "Pick Newspaper under Theme on the website for paper colors and serif headlines. The Chrome extension gets the same choice, and the card grid, in its next store update.",
        vi: "Chọn Báo giấy trong mục Giao diện trên web để có nền màu giấy và tiêu đề chữ có chân. Tiện ích Chrome sẽ có lựa chọn này, cùng lưới thẻ, ở bản cập nhật tiếp theo trên cửa hàng.",
      },
      href: "/",
    },
    {
      label: {
        en: "Short summaries, fully translated",
        vi: "Tóm tắt ngắn, dịch đầy đủ",
      },
      text: {
        en: "A summary is one sentence: at most 140 characters in English and 160 in Vietnamese. Before, Vietnamese summaries ran almost twice as long as the English ones. A trailing credit such as (Kiran Stacey/The Guardian) is gone from headlines, and a summary that only repeats its headline is written again.",
        vi: "Tóm tắt giờ là một câu, tối đa 140 ký tự tiếng Anh và 160 ký tự tiếng Việt. Trước đây bản tiếng Việt dài gần gấp đôi bản tiếng Anh. Phần ghi tác giả ở cuối tiêu đề, như (Kiran Stacey/The Guardian), đã được bỏ, và tóm tắt chỉ lặp lại tiêu đề sẽ được viết lại.",
      },
      href: "/",
    },
    {
      label: {
        en: "Share as an image, with text and a pencil",
        vi: "Chia sẻ dạng ảnh, có chữ và bút vẽ",
      },
      text: {
        en: "Add your own text to the card and draw on it with a pencil, then share or save the image.",
        vi: "Thêm chữ của bạn vào thẻ ảnh và vẽ lên đó bằng bút, rồi chia sẻ hoặc lưu ảnh.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Preview a story, or pull to the next one",
        vi: "Xem nhanh tin, hoặc kéo sang tin sau",
      },
      text: {
        en: "On iPhone, press and hold a story in a list to preview it. At the end of a story page, pull up until the ring is full and let go to open the next one.",
        vi: "Trên iPhone, nhấn giữ một tin trong danh sách để xem trước. Ở cuối trang tin, kéo lên đến khi vòng tròn đầy rồi thả tay để mở tin tiếp theo.",
      },
      href: "/ios",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "The home page is a card grid, with the date in the header and Load more for earlier days after sign-in.",
        vi: "Trang chủ chuyển sang lưới thẻ, có ngày ở đầu trang và nút Xem thêm cho các ngày trước sau khi đăng nhập.",
      },
      commit: "0e61a7b0",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "A Newspaper theme joins the default AI;DR look.",
        vi: "Thêm giao diện Báo giấy bên cạnh giao diện AI;DR mặc định.",
      },
      commit: "dc2a94ef",
    },
    {
      kind: "feature",
      scope: "extension",
      text: {
        en: "The new tab uses the same card grid, with Load more and no sign-in. It shows one day by default. In the next store update.",
        vi: "Tab mới dùng cùng lưới thẻ, có nút Xem thêm và không cần đăng nhập. Mặc định hiện một ngày. Có ở bản cập nhật tiếp theo trên cửa hàng.",
      },
      commit: "bf305173",
    },
    {
      kind: "feature",
      scope: "extension",
      text: {
        en: "The new tab can use the Newspaper theme. In the next store update.",
        vi: "Tab mới dùng được giao diện Báo giấy. Có ở bản cập nhật tiếp theo trên cửa hàng.",
      },
      commit: "b74fe442",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Four tabs, Today, Feed, Archive and Search, with serif headlines by default. On TestFlight in iPhone 0.1.26.",
        vi: "Bốn tab Hôm nay, Feed, Lưu trữ và Tìm kiếm, tiêu đề mặc định dùng chữ có chân. Đã có trên TestFlight, bản iPhone 0.1.26.",
      },
      commit: "6545188b",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Today lists the rest of the day and earlier days under the brief, and topics are picked from a compact sheet.",
        vi: "Tab Hôm nay liệt kê các tin còn lại và các ngày trước ngay dưới bản tin ngắn, chủ đề được chọn trong một bảng gọn.",
      },
      commit: "e3578a36",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Story actions sit inside the page, and a picture or video can be reported.",
        vi: "Các nút thao tác nằm ngay trong trang tin, và có thể báo ảnh hoặc video lỗi.",
      },
      commit: "d0e69625",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Feed pages take a soft color from the picture, and each highlighted name keeps one color. Press and hold a name to search it.",
        vi: "Trang trong Feed lấy màu nhẹ từ ảnh, mỗi tên được tô giữ một màu. Nhấn giữ một tên để tìm.",
      },
      commit: "d443a573",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "The story page links to the original article next to the aidr.today link.",
        vi: "Trang tin có liên kết tới bài gốc cạnh liên kết aidr.today.",
      },
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Share as an image lets you add text and draw with a pencil.",
        vi: "Chia sẻ dạng ảnh cho phép thêm chữ và vẽ bằng bút.",
      },
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Optional anonymous usage events, on by default, with a switch under Settings.",
        vi: "Số liệu dùng ẩn danh là tùy chọn, bật sẵn, và có công tắc trong Cài đặt.",
      },
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Pull past the end of a story to open the next one. On TestFlight in iPhone 0.1.19.",
        vi: "Kéo quá cuối một tin để mở tin tiếp theo. Đã có trên TestFlight, bản iPhone 0.1.19.",
      },
      commit: "068d518c",
      pr: 1272,
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Settings has one page per topic, with the current value on each row. On TestFlight in iPhone 0.1.19.",
        vi: "Cài đặt chia mỗi mục một trang, mỗi dòng hiện giá trị đang chọn. Đã có trên TestFlight, bản iPhone 0.1.19.",
      },
      commit: "e23e4240",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Story videos play on the story page. In iPhone 0.1.22.",
        vi: "Video của tin phát ngay trên trang tin. Có trong bản iPhone 0.1.22.",
      },
      commit: "c20c35a8",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Hashtags are tappable and open Search with that tag, the headline text can be selected, and the image credit sits under the picture.",
        vi: "Hashtag chạm được và mở Tìm kiếm với thẻ đó, chữ ở tiêu đề chọn được, phần ghi nguồn ảnh nằm ngay dưới ảnh.",
      },
      commit: "c20c35a8",
    },
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "Long-press a story to preview it, with its pictures painted from cache. In iPhone 0.1.22.",
        vi: "Nhấn giữ một tin để xem nhanh, ảnh hiện từ bộ nhớ đệm. Có trong bản iPhone 0.1.22.",
      },
      commit: "5bee73d6",
    },
    {
      kind: "fix",
      scope: "ios",
      text: {
        en: "The Trending label reads Trending in Vietnamese, as it does on the site.",
        vi: "Nhãn Trending hiện bằng tiếng Việt, giống như trên web.",
      },
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Summaries are one sentence, at most 140 characters in English and 160 in Vietnamese, and a Vietnamese summary may not run a quarter longer than its English pair.",
        vi: "Tóm tắt là một câu, tối đa 140 ký tự tiếng Anh và 160 ký tự tiếng Việt, và bản tiếng Việt không được dài hơn bản tiếng Anh đi kèm quá một phần tư.",
      },
      commit: "8e16ff34",
    },
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "Earlier days on the home page need a free account in every layout, not only the card grid. Signed out, the Older days button asks you to sign in. Today stays open to everyone.",
        vi: "Các ngày trước trên trang chủ cần tài khoản miễn phí ở mọi kiểu hiển thị, không chỉ lưới thẻ. Khi chưa đăng nhập, nút Ngày cũ hơn sẽ mời bạn đăng nhập. Hôm nay vẫn mở cho mọi người.",
      },
    },
  ],
};
