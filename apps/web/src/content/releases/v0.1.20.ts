import type { Release } from "../../lib/releases/types";

export const release: Release = {
  version: "0.1.20",
  date: "2026-11-30",
  from: "2026-11-25",
  to: "2026-11-30",
  compare: { base: "web-v0.1.19", head: "web-v0.1.20" },
  title: {
    en: "Simpler story rows and a support page",
    vi: "Dòng tin gọn hơn và trang hỗ trợ",
  },
  intro: {
    en: "Story rows now show the headline and one short line under it, and one switch hides the right column. A new support page answers common questions about the site, the Chrome extension and the iPhone app, which is now in a TestFlight beta. Most of this release's 152 changes went into that app.",
    vi: "Mỗi dòng tin giờ chỉ có tiêu đề và một dòng ngắn bên dưới, và chỉ cần một nút để ẩn cột bên phải. Trang hỗ trợ mới trả lời các câu hỏi thường gặp về trang web, tiện ích Chrome và ứng dụng iPhone, hiện đang thử nghiệm qua TestFlight. Phần lớn 152 thay đổi trong bản này dành cho ứng dụng đó.",
  },
  stats: [
    { value: "152", label: { en: "changes", vi: "thay đổi" } },
    { value: "3", label: { en: "features", vi: "tính năng" } },
    { value: "4", label: { en: "fixes", vi: "bản sửa lỗi" } },
  ],
  cover: {
    src: "/releases/v0.1.20/cover.webp",
    width: 1440,
    height: 900,
    alt: {
      en: "The aidr.today support page: how to install the iPhone app from TestFlight, what to do when a summary or translation is wrong, and how a publisher can remove a source or picture.",
      vi: "Trang hỗ trợ của aidr.today: cách cài ứng dụng iPhone qua TestFlight, cần làm gì khi tóm tắt hay bản dịch sai, và cách để trang nguồn yêu cầu gỡ tin hoặc ảnh.",
    },
  },
  highlights: [
    {
      label: { en: "Simpler story rows", vi: "Dòng tin gọn hơn" },
      text: {
        en: "Each row is the headline plus one small line with the topic and the source. Pictures and vote counts are off by default, and you can turn each one back on under Aa. The lead headline no longer runs long.",
        vi: "Mỗi dòng gồm tiêu đề và một dòng nhỏ ghi chủ đề cùng trang nguồn. Ảnh nhỏ và số bình chọn mặc định tắt, bạn có thể bật lại từng thứ trong Aa. Tiêu đề tin chính cũng không còn kéo quá dài.",
      },
      href: "/",
    },
    {
      label: { en: "Hide the right column", vi: "Ẩn cột bên phải" },
      text: {
        en: "One switch under Aa hides the trending list and the side panels, so the stories use the full width of the page.",
        vi: "Một nút trong Aa ẩn danh sách trending và các khung bên cạnh, để tin chiếm hết chiều ngang trang.",
      },
      href: "/",
    },
    {
      label: { en: "A support page", vi: "Trang hỗ trợ" },
      text: {
        en: "aidr.today/support explains how to install the iPhone beta, what to do when a summary or translation is wrong, and how a publisher can ask us to remove a source or a picture. The privacy policy now covers the iPhone app too.",
        vi: "aidr.today/support hướng dẫn cài bản thử nghiệm trên iPhone, cần làm gì khi tóm tắt hay bản dịch sai, và cách để trang nguồn yêu cầu gỡ tin hoặc ảnh. Chính sách quyền riêng tư giờ cũng áp dụng cho ứng dụng iPhone.",
      },
      href: "/support",
    },
    {
      label: {
        en: "The new tab matches the homepage",
        vi: "Tab mới giống trang chủ",
      },
      text: {
        en: "The Chrome extension's new tab now has the homepage's header, topic chips, AI;DR card, lead story, trending list and ranked list, with the same simple rows.",
        vi: "Tab mới của tiện ích Chrome giờ có phần đầu trang, các nút chủ đề, thẻ AI;DR, tin chính, danh sách trending và danh sách xếp hạng như trang chủ, cùng kiểu dòng tin gọn.",
      },
      href: "/extension",
    },
  ],
  changes: [
    {
      kind: "feature",
      scope: "web",
      text: {
        en: "New support page, and the privacy policy covers the iPhone app.",
        vi: "Thêm trang hỗ trợ, và chính sách quyền riêng tư áp dụng cho cả ứng dụng iPhone.",
      },
      commit: "c9327e5",
    },
    {
      kind: "feature",
      scope: "extension",
      text: {
        en: "The new tab matches the aidr.today homepage and shares its reader view code with the site.",
        vi: "Tab mới giống trang chủ aidr.today và dùng chung phần mã đọc tin với trang web.",
      },
      commit: "1709408",
      pr: 1150,
    },
    {
      kind: "feature",
      scope: "video",
      text: {
        en: "A job uploads daily videos that were missed, oldest day first, so day pages get their video back.",
        vi: "Có thêm một lượt tải lên các video hằng ngày bị thiếu, bắt đầu từ ngày cũ nhất, để trang ngày có lại video.",
      },
      commit: "597366d",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Story rows show the headline and one meta line, pictures and votes are off by default, the lead headline is capped, and one switch hides the right column. The new tab got the same change.",
        vi: "Dòng tin chỉ có tiêu đề và một dòng thông tin, ảnh nhỏ và số bình chọn mặc định tắt, tiêu đề tin chính có giới hạn độ dài, và một nút để ẩn cột bên phải. Tab mới cũng được đổi như vậy.",
      },
      commit: "c0ad3b8",
    },
    {
      kind: "fix",
      scope: "web",
      text: {
        en: "Day pages have space between the video and the story list.",
        vi: "Trang ngày có khoảng cách giữa video và danh sách tin.",
      },
      commit: "4f2ab03",
    },
    {
      kind: "fix",
      scope: "telegram",
      text: {
        en: "Story pictures from sites without https now show up in Telegram posts.",
        vi: "Ảnh của tin từ các trang không dùng https giờ hiện được trong bài đăng Telegram.",
      },
      commit: "27d9635",
      pr: 1146,
    },
    {
      kind: "fix",
      scope: "telegram",
      text: {
        en: "The daily video still posts to Telegram when its YouTube button cannot be found.",
        vi: "Video hằng ngày vẫn được đăng lên Telegram khi không tìm được nút YouTube của nó.",
      },
      commit: "13b14ef",
      pr: 1149,
    },
    {
      kind: "perf",
      scope: "web",
      text: {
        en: "The homepage is cached once for every Cloudflare location, so it loads faster in more places.",
        vi: "Trang chủ được lưu đệm chung cho mọi điểm Cloudflare, nên tải nhanh hơn ở nhiều nơi hơn.",
      },
      commit: "5688f6b",
    },
  ],
};
