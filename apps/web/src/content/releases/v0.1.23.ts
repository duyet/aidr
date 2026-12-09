import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.23",
  date: "2026-12-07",
  from: "2026-12-02",
  to: "2026-12-07",
  compare: { base: "web-v0.1.22", head: "web-v0.1.23" },
  title: {
    en: "Shorter summaries, and more in the iPhone app",
    vi: "Tóm tắt ngắn hơn, và thêm nhiều thứ trong ứng dụng iPhone",
  },
  intro: {
    en: "Every story now has a one-sentence summary, in English and in Vietnamese. The iPhone app opens the original article from the story page, shows Trending in Vietnamese, and turns a story into an image you can write and draw on.",
    vi: "Mỗi tin giờ có bản tóm tắt một câu, bằng tiếng Anh và tiếng Việt. Ứng dụng iPhone mở được bài gốc ngay từ trang tin, hiện nhãn Trending bằng tiếng Việt, và biến một tin thành ảnh để bạn viết và vẽ lên.",
  },
  stats: [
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
        en: "Read the original, from the iPhone story page",
        vi: "Mở bài gốc từ trang tin trên iPhone",
      },
      text: {
        en: "The story page has a link to the original article next to the aidr.today link. The byline above the headline is shorter: the publisher and the time.",
        vi: "Trang tin có liên kết tới bài gốc, đặt cạnh liên kết aidr.today. Dòng tên nguồn phía trên tiêu đề cũng gọn hơn: trang nguồn và thời gian.",
      },
      href: "/ios",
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
        en: "An anonymous usage switch",
        vi: "Công tắc số liệu dùng ẩn danh",
      },
      text: {
        en: "The app can send anonymous counts, such as that a story was opened or shared, under a random id that belongs to no account. Turn it off in Settings and the id is deleted. The app has no tracking code and no ads.",
        vi: "Ứng dụng có thể gửi các lượt đếm ẩn danh, ví dụ một tin đã được mở hay chia sẻ, kèm một mã ngẫu nhiên không thuộc tài khoản nào. Tắt trong Cài đặt thì mã này bị xóa. Ứng dụng không có mã theo dõi và không có quảng cáo.",
      },
      href: "/privacy",
    },
    {
      label: {
        en: "Pull past the end for the next story",
        vi: "Kéo quá cuối trang để sang tin sau",
      },
      text: {
        en: "On the iPhone story page, pull up past the end of the page and the next story opens. A ring fills as you pull. Let go once it is full. This is in iPhone 0.1.19, on TestFlight now. The App Store still has an older version.",
        vi: "Trên trang tin của ứng dụng iPhone, kéo trang lên quá phần cuối để mở tin tiếp theo. Vòng tròn đầy dần khi kéo, đầy rồi thì thả tay. Tính năng có trong bản iPhone 0.1.19, đã có trên TestFlight. App Store vẫn là bản cũ hơn.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Play story videos in the iPhone app",
        vi: "Xem video của tin ngay trong ứng dụng iPhone",
      },
      text: {
        en: "A story with a video now plays it on the story page, no need to leave the app. This comes in iPhone 0.1.22.",
        vi: "Tin có video giờ phát ngay trên trang tin, không cần rời ứng dụng. Tính năng có trong bản iPhone 0.1.22.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Tap a hashtag to see its stories",
        vi: "Chạm vào hashtag để xem các tin cùng chủ đề",
      },
      text: {
        en: "Hashtags on a story are tappable and open a tag screen with the stories that share it. You can also select the headline text to copy it, and the image credit now sits inline under the picture. All in iPhone 0.1.22.",
        vi: "Hashtag trên một tin giờ chạm được và mở màn hình thẻ với các tin cùng thẻ đó. Bạn cũng có thể chọn chữ ở tiêu đề để sao chép, còn phần ghi nguồn ảnh nằm ngay dưới ảnh. Tất cả có trong bản iPhone 0.1.22.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Long-press to preview a story",
        vi: "Nhấn giữ để xem nhanh một tin",
      },
      text: {
        en: "Press and hold a story in the list to preview it without opening it. This comes in iPhone 0.1.22.",
        vi: "Nhấn giữ một tin trong danh sách để xem nhanh mà không cần mở. Tính năng có trong bản iPhone 0.1.22.",
      },
      href: "/ios",
    },
    {
      label: {
        en: "Settings, one page per topic",
        vi: "Cài đặt, mỗi mục một trang",
      },
      text: {
        en: "Settings is a short list of rows, such as Language, Display & text, Layout and Notifications. Each row shows its current value and opens a page of its own. This is also in iPhone 0.1.19 on TestFlight, not yet in the App Store.",
        vi: "Cài đặt giờ là danh sách ngắn các mục như Ngôn ngữ, Hiển thị và chữ, Bố cục, Thông báo. Mỗi dòng hiện giá trị đang chọn và mở ra một trang riêng. Tính năng này cũng có trong bản iPhone 0.1.19 trên TestFlight, chưa có trên App Store.",
      },
      href: "/ios",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "ios",
      text: {
        en: "The story page links to the original article next to the aidr.today link, and the byline is cleaner.",
        vi: "Trang tin có liên kết tới bài gốc cạnh liên kết aidr.today, và dòng tên nguồn gọn hơn.",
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
        en: "Hashtags are tappable and open a tag screen, the headline text can be selected, and the image credit sits inline. In iPhone 0.1.22.",
        vi: "Hashtag chạm được và mở màn hình thẻ, chữ ở tiêu đề chọn được, phần ghi nguồn ảnh nằm ngay dưới ảnh. Có trong bản iPhone 0.1.22.",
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
  ],
};
